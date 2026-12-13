import { existsSync, readFileSync } from "node:fs";
import { spawn } from "node:child_process";
import { networkInterfaces } from "node:os";
import { fileURLToPath } from "node:url";
import { checkToyAccess, toyOrigins } from "./toy-access.mjs";
import {
  integerOption,
  killServices,
  lobbyPort,
  removeServicesFile,
  requireFreePort,
  roomsPort,
  runStage,
  serviceEnvironments,
  servicesFile,
  stagedLibraries,
  startService,
  waitForJson,
  waitForServicesExit,
  writeServicesFile,
} from "./services-process.mjs";

const port = integerOption(process.env.PORT, "PORT", 8080);
if (port < 1 || port > 65535)
  throw new Error("PORT must be between 1 and 65535.");
const maxRooms = integerOption(process.env.MAX_ROOMS, "MAX_ROOMS", 20);
if (maxRooms < 1) throw new Error("MAX_ROOMS must be a positive integer.");
const origins = process.argv.includes("--toy") ? toyOrigins() : null;
const host = origins ? "127.0.0.1" : process.env.HOST?.trim() || "0.0.0.0";
if (origins) process.env.TOY_ORIGINS = origins.join(",");
const webRoot = fileURLToPath(new URL("../frontend/dist/", import.meta.url));
const heartbeatIntervalMs =
  process.env.HEARTBEAT_INTERVAL_MS?.trim() || undefined;
const instanceTtlMs = process.env.INSTANCE_TTL_MS?.trim() || undefined;
const internalSecret = process.env.INTERNAL_SECRET?.trim() || undefined;
const trustLocalProxy = process.env.TRUST_LOCAL_PROXY?.trim() || undefined;

const lanIPs = [];
for (const [name, list] of Object.entries(networkInterfaces())) {
  for (const ip of list ?? []) {
    if (
      ip.family === "IPv4" &&
      !ip.internal &&
      !/^(utun|awdl|llw|tun|tap)|clash|vmware|virtualbox|vEthernet/i.test(
        name,
      ) &&
      !/^(169\.254\.|198\.1[89]\.)/.test(ip.address)
    )
      lanIPs.push([name, ip.address]);
  }
}

function addresses(existing = false) {
  const url = new URL(`http://127.0.0.1:${port}`);
  url.searchParams.set("online", "1");
  for (const [, ip] of lanIPs) url.searchParams.append("lan", ip);
  console.log(`\nThis computer: ${url.href}`);
  for (const [name, ip] of lanIPs) {
    console.log(`LAN (${name}): http://${ip}:${port}/?online=1`);
  }
  console.log(
    existing
      ? "The existing backend is still running in its original window. Both players must use the same server.\n"
      : "Keep this window open. Both players must use the same server.\n",
  );
  if (
    process.env.MYGO_OPEN_BROWSER !== "1" ||
    process.env.MYGO_NO_BROWSER === "1"
  )
    return;
  const [command, args] = {
    win32: ["rundll32.exe", ["url.dll,FileProtocolHandler", url.href]],
    darwin: ["open", [url.href]],
  }[process.platform] ?? ["xdg-open", [url.href]];
  const browser = spawn(command, args, {
    stdio: "ignore",
    windowsHide: true,
    detached: true,
  });
  browser.on("error", () =>
    console.log("Open the address above in your browser."),
  );
  browser.unref();
}

// Reuse only a server that identifies itself as this application. The port
// probes below report unrelated listeners instead of treating them as ready.
const running = await fetch(`http://127.0.0.1:${port}/api/health`, {
  signal: AbortSignal.timeout(1000),
})
  .then((r) => r.json())
  .catch(() => null);
if (running?.app === "mygo-scala" && running.ok) {
  if (origins)
    throw new Error(
      "已有服务正在运行。请先用 npm run toy:check 检查。更改来源需停止旧服务后重新启动。",
    );
  console.log("The MyGO Scala server is already running.");
  addresses(true);
  process.exit(0);
}
async function checkPorts() {
  if (port === lobbyPort || port === roomsPort)
    throw new Error("PORT conflicts with an internal service port.");
  const busy = `Port ${port} is already in use. Close that server or set PORT to another port.`;
  await requireFreePort(port, busy, host);
  if (host === "0.0.0.0") await requireFreePort(port, busy);
  for (const [role, rolePort] of [
    ["lobby", lobbyPort],
    ["rooms", roomsPort],
  ]) {
    await requireFreePort(
      rolePort,
      `Port ${rolePort} (${role}) is already in use. Close the old server before starting the three services.`,
    );
  }
}
await checkPorts();
if (
  !existsSync(new URL("../frontend/dist/index.html", import.meta.url)) ||
  !existsSync(
    new URL("../backend/src/main/resources/simulation.js", import.meta.url),
  )
)
  throw new Error(
    "Build the project first with npm run build, or use npm run lan.",
  );

// The launcher ships one artifact and chooses each service role at runtime, so
// rebuild the staged JVM distribution before spawning the three processes.
console.log(
  (await stagedLibraries()).length > 0
    ? "Rebuilding the staged Scala backend..."
    : "Building the staged Scala backend (the first build can take a while)...",
);
await runStage();
// A second launcher may have claimed these ports during a long first build.
await checkPorts();
if ((await stagedLibraries()).length === 0)
  throw new Error(
    "sbt Universal/stage did not produce jars in backend/target/universal/stage/lib.",
  );

console.log(
  "Starting the rooms, lobby and edge services. Waiting for the server to become ready...",
);
const services = [];
try {
  for (const service of serviceEnvironments({
    edgePort: port,
    host,
    webRoot,
    maxRooms,
    heartbeatIntervalMs,
    instanceTtlMs,
    internalSecret,
    trustLocalProxy,
  }))
    services.push(startService(service));
} catch (error) {
  killServices(services, "SIGTERM");
  await waitForServicesExit(services, 5000);
  throw error;
}

let shuttingDown = false;
let exitCode = 0;
let remaining = services.length;
let finished = false;

async function finish() {
  if (finished) return;
  finished = true;
  await removeServicesFile().catch(() => {});
  process.exit(exitCode);
}

function finishIfStopped() {
  if (shuttingDown && remaining === 0) void finish();
}

function beginShutdown(code) {
  if (shuttingDown) return;
  shuttingDown = true;
  exitCode = code;
  killServices(services, "SIGTERM");
  // Detached JVMs should stop promptly; force them so a stuck process cannot
  // keep the launcher window open forever, then stop waiting for stragglers.
  setTimeout(() => killServices(services, "SIGKILL"), 6000).unref();
  setTimeout(() => {
    if (remaining === 0) return;
    console.error("Some services did not stop. Closing the launcher anyway.");
    void finish();
  }, 12000).unref();
  finishIfStopped();
}

try {
  await writeServicesFile(services);
} catch (error) {
  killServices(services, "SIGTERM");
  await waitForServicesExit(services, 5000);
  killServices(services, "SIGKILL");
  throw error;
}

function requestedStop(pid) {
  if (process.platform !== "win32" || !pid) return false;
  try {
    const records = JSON.parse(readFileSync(servicesFile, "utf8"));
    return records.some(
      (record) => record.pid === pid && record.stopRequested === true,
    );
  } catch (error) {
    // The stop script may already have finished its cleanup.
    return error.code === "ENOENT";
  }
}

for (const service of services) {
  let handled = false;
  const stopped = (detail) => {
    if (handled) return;
    handled = true;
    remaining -= 1;
    if (shuttingDown) {
      finishIfStopped();
      return;
    }
    if (requestedStop(service.child.pid)) {
      beginShutdown(0);
      return;
    }
    console.error(
      `The ${service.role} service ${detail}. Stopping the other services...`,
    );
    beginShutdown(1);
  };
  service.child.on("error", (error) => {
    stopped(`could not start (${error.message})`);
  });
  service.child.on("exit", (code, signal) => {
    stopped(`exited unexpectedly (${signal ?? `code ${code}`})`);
  });
}

// sbt spawning is not readiness. Print playable addresses only after the edge
// answers /api/health with this application's payload.
waitForJson(
  `http://127.0.0.1:${port}/api/health`,
  (body) => body?.app === "mygo-scala" && body.ok,
  {
    label: "the edge to become ready",
    timeoutMs: 180000,
    intervalMs: 500,
    services,
    aborted: () => shuttingDown,
  },
)
  .then(async () => {
    if (shuttingDown) return;
    if (!origins) return addresses();
    const base = `http://127.0.0.1:${port}`;
    if (!(await checkToyAccess(base, origins)))
      throw new Error("TOY 联机检查失败。请检查上方错误。");
    console.log(
      `TOY 后端已就绪，仅监听本机 ${base}。保留此窗口。\n请将自己的公网 HTTPS/WSS 入口转发到这里，详见 docs/toy-online.md。`,
    );
  })
  .catch((error) => {
    if (shuttingDown) return;
    console.error(error.message);
    beginShutdown(1);
  });

// Closing the launcher window stops the whole local topology, not one role.
const signals =
  process.platform === "win32"
    ? ["SIGINT", "SIGTERM"]
    : ["SIGINT", "SIGTERM", "SIGHUP"];
for (const signal of signals) process.on(signal, () => beginShutdown(0));
