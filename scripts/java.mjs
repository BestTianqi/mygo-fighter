import { existsSync, mkdirSync, readdirSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { basename, dirname, join, resolve } from "node:path";

const root = resolve(fileURLToPath(new URL("../", import.meta.url)));

// Generated projects can share the checkout's portable binaries and caches.
// Never search arbitrary parent directories for executables.
export function toolchainRoots(
  project = root,
  configured = process.env.MYGO_TOOLCHAIN,
) {
  const roots = [join(project, "output", "toolchain")];
  if (configured?.trim()) roots.push(resolve(configured.trim()));
  const editions = dirname(project);
  const output = dirname(editions);
  if (
    basename(editions) === "editions" &&
    basename(output) === "output" &&
    existsSync(join(project, "edition.json")) &&
    existsSync(join(dirname(output), "scripts", "package-editions.mjs"))
  )
    roots.push(join(output, "toolchain"));
  return [...new Set(roots)];
}

function jdks(folder) {
  try {
    return readdirSync(folder)
      .filter((name) => /^jdk-?\d/i.test(name))
      .sort((a, b) => b.localeCompare(a, "en", { numeric: true }))
      .map((name) => join(folder, name));
  } catch {
    return [];
  }
}

export function javaEnvironment() {
  const candidates = [
    process.env.JAVA_HOME,
    ...toolchainRoots().flatMap(jdks),
    ...(process.platform === "win32" && process.env.ProgramFiles
      ? ["Microsoft", "Eclipse Adoptium", "Java"].flatMap((vendor) =>
          jdks(join(process.env.ProgramFiles, vendor)),
        )
      : []),
    ...(process.platform === "darwin"
      ? [
          "/opt/homebrew/opt/openjdk@21/libexec/openjdk.jdk/Contents/Home",
          "/usr/local/opt/openjdk@21/libexec/openjdk.jdk/Contents/Home",
        ]
      : []),
  ].filter(Boolean);
  candidates.push(undefined);
  // Probe each candidate instead of trusting JAVA_HOME or the system version:
  // a stale JDK selection should still allow a compatible local installation.
  for (const home of candidates) {
    if (home && !existsSync(home)) continue;
    const executable = home
      ? `${home}/bin/java${process.platform === "win32" ? ".exe" : ""}`
      : "java";
    const result = spawnSync(executable, ["-version"], { encoding: "utf8" });
    const version = Number(
      ((result.stderr ?? "") + (result.stdout ?? "")).match(
        /version "(\d+)/,
      )?.[1] ?? 0,
    );
    if (result.status === 0 && version >= 21) {
      const env = { ...process.env };
      if (home) env.JAVA_HOME = home;
      else delete env.JAVA_HOME;
      if (process.platform === "win32") {
        // JLine extracts its console DLL here, including in forked sbt JVMs.
        const temp = fileURLToPath(
          new URL("../output/java-tmp/", import.meta.url),
        );
        mkdirSync(temp, { recursive: true });
        env.TEMP = env.TMP = temp;
      }
      return env;
    }
  }
  throw new Error(
    "LAN hosting requires JDK 21+ and sbt. Set JAVA_HOME to a JDK or point MYGO_TOOLCHAIN to the project output/toolchain folder. For local play use Play.cmd.",
  );
}
