import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

// Keep the server (request destination) separate from the TOY frame (Origin).
export function httpsOrigin(raw, name) {
  const value = raw.trim();
  const url = URL.canParse(value) && new URL(value);
  if (
    !url ||
    url.protocol !== "https:" ||
    url.username ||
    url.password ||
    url.hostname.includes("*") ||
    url.port === "0" ||
    !/^https:\/\/[^/?#\\\s@]+\/?$/i.test(value)
  )
    throw new Error(`${name} 需要 HTTPS 根地址，不能包含账号、路径或参数。`);
  return url.origin;
}

export function toyOrigins(raw = process.env.TOY_ORIGINS) {
  return (raw?.trim() || "https://www.bilibilitoy.com")
    .split(",")
    .map((s) => httpsOrigin(s, "TOY_ORIGINS"));
}

// No player token, room creation or sign-in. The socket check verifies only
// routing and Origin handling. A real WebSocket upgrade needs a room.
export async function checkToyAccess(base, origins) {
  let ok = true;
  async function probe(path, headers, check) {
    const label = `${base}${path} ${headers.Origin ?? ""}`.trim();
    try {
      const response = await fetch(base + path, {
        method: headers["Access-Control-Request-Method"] ? "OPTIONS" : "GET",
        headers,
        redirect: "error",
        signal: AbortSignal.timeout(8000),
      });
      const data = await response.json().catch(() => null);
      const issue = check(response, data);
      if (issue) throw new Error(`HTTP ${response.status}，${issue}`);
      console.log(`OK  ${label}`);
    } catch (error) {
      ok = false;
      console.error(`FAIL  ${label}  ${error.cause?.code ?? error.message}`);
    }
  }
  await probe("/api/health", {}, (r, info) => {
    if (!r.ok || info?.app !== "mygo-scala") return "未到达 MyGO 后端";
    if (!info.ok) return "服务异常 " + JSON.stringify(info.services);
  });
  for (const Origin of origins) {
    await probe(
      "/api/createroom",
      {
        Origin,
        "Access-Control-Request-Method": "POST",
        "Access-Control-Request-Headers": "content-type",
      },
      ({ status, headers }) => {
        if (status === 404) return "请更新 edge 并确认代理转发 OPTIONS";
        const allows = (key, value) =>
          headers
            .get("access-control-allow-" + key)
            ?.toLowerCase()
            .split(/\s*,\s*/)
            .includes(value);
        if (
          status !== 204 ||
          headers.get("access-control-allow-origin") !== Origin ||
          !allows("methods", "post") ||
          !allows("headers", "content-type")
        )
          return "跨域预检失败，请核对 TOY_ORIGINS 和代理";
      },
    );
    await probe("/ws", { Origin }, (r, body) => {
      if (r.status !== 400 || body?.error !== "缺少房间码")
        return "请核对 /ws 路由和 TOY_ORIGINS";
    });
  }
  return ok;
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  const target = process.argv[2];
  const port = Number(process.env.PORT?.trim() || 8080);
  const base = target
    ? httpsOrigin(target, "目标服务器")
    : `http://127.0.0.1:${port}`;
  if (await checkToyAccess(base, toyOrigins()))
    console.log("基础检查通过。平台权限和 WSS 升级仍需在 TOY 内开房验证。");
  else process.exitCode = 1;
}
