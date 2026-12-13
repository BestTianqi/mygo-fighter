import {
  cp,
  mkdir,
  readFile,
  readdir,
  realpath,
  rm,
  writeFile,
} from "node:fs/promises";
import { join, relative } from "node:path";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { mediaUrls, projectEdition } from "./web-catalog.mjs";

const root = await realpath(fileURLToPath(new URL("../", import.meta.url)));
const web = join(root, "frontend/dist");
const app = JSON.parse(await readFile(join(web, "assets.json"), "utf8"));
if (app.edition !== "full")
  throw new Error("Run the full production build first");
const output = await realpath(join(root, "output"));
if (relative(root, output) !== "output") throw new Error("Unsafe output path");
const release = join(output, "editions");
await mkdir(release, { recursive: true });
if ((await realpath(release)) !== release)
  throw new Error("Refusing a linked output folder");

// Posters and fonts already exist byte-for-byte in Vite's output. Store their
// source paths once and recover them before the first rebuild of a release.
const imports = {};
const built = new Map();
const digest = async (path) =>
  createHash("sha256")
    .update(await readFile(path))
    .digest("hex");
for (const name of await readdir(join(web, "assets"))) {
  if (/\.(woff2|webp)$/.test(name))
    built.set(await digest(join(web, "assets", name)), name);
}
const inputs = [
  "frontend/src",
  "frontend/index.html",
  "frontend/package.json",
  "frontend/tsconfig.json",
  "frontend/tsconfig.kernel.json",
  "frontend/vite.config.ts",
  "backend/src/main/scala",
  "backend/src/main/resources",
  "backend/build.sbt",
  "backend/project/build.properties",
  "backend/project/plugins.sbt",
  "backend/.scalafmt.conf",
  "package-lock.json",
  "start-lan.cmd",
  "start-lan.sh",
  "stop-lan.cmd",
  ...[
    "build-frontend.mjs",
    "build-simulation.mjs",
    "java.mjs",
    "kernel.mjs",
    "play-local.mjs",
    "prepare-web-assets.mjs",
    "scala-process.mjs",
    "scala.mjs",
    "services-process.mjs",
    "stages.json",
    "start.mjs",
    "toy-access.mjs",
    "stop-lan.ps1",
    "web-catalog.mjs",
    "check-protocol.mjs",
    "check-kernel.mjs",
    "check-arcade-combat.mjs",
    "check-server-snapshots.mjs",
  ].map((f) => "scripts/" + f),
];
for (const dir of ["assets/fonts", "assets/ui/fight-posters"]) {
  for (const name of await readdir(join(root, dir))) {
    const path = dir + "/" + name;
    const match = built.get(await digest(join(root, path)));
    if (match) imports[path] = match;
    else inputs.push(path);
  }
}
const project = JSON.parse(await readFile(join(root, "package.json"), "utf8"));
const commands = [
  "build",
  "build:pages",
  "typecheck",
  "stage",
  "dev",
  "start",
  "lan",
  "check:backend",
];
project.scripts = {
  ...Object.fromEntries(commands.map((k) => [k, project.scripts[k]])),
  play: "node scripts/play-local.mjs",
  check:
    "npm run typecheck && node scripts/check-kernel.mjs && node scripts/check-arcade-combat.mjs && node scripts/check-server-snapshots.mjs && node scripts/check-protocol.mjs",
};

for (const edition of ["full", "lite"]) {
  const label = "MyGO-Fighter-" + edition;
  const folder = join(release, label);
  await rm(folder, { recursive: true, force: true });
  const dest = join(folder, "frontend/dist");
  await mkdir(join(dest, "media"), { recursive: true });
  for (const item of inputs)
    await cp(join(root, item), join(folder, item), { recursive: true });
  const catalog = edition === "full" ? app : projectEdition(app, edition, []);
  for (const file of await readdir(web))
    if (!["assets.json", "media"].includes(file))
      await cp(join(web, file), join(dest, file), { recursive: true });
  for (const url of mediaUrls(catalog)) {
    if (!/^\/media\/[a-f0-9]{20}\.(webp|mp3|mp4|png)$/.test(url))
      throw new Error("Invalid source " + url);
    await cp(join(web, url.slice(1)), join(dest, url.slice(1)));
  }
  await writeFile(join(dest, "assets.json"), JSON.stringify(catalog));
  await writeFile(
    join(folder, "edition.json"),
    JSON.stringify({ edition, version: project.version, imports }),
  );
  await writeFile(
    join(folder, "package.json"),
    JSON.stringify(project, null, 2) + "\n",
  );
  await writeFile(
    join(folder, "Play.cmd"),
    [
      "@echo off",
      "setlocal",
      'cd /d "%~dp0"',
      "where node >nul 2>nul",
      "if errorlevel 1 (",
      "  echo Install Node.js 22.12+ or 24 LTS.",
      "  pause",
      "  exit /b 1",
      ")",
      "node scripts/play-local.mjs",
      "if errorlevel 1 pause",
      "",
    ].join("\r\n"),
  );
  await writeFile(
    join(folder, "README.md"),
    `# MyGO!!!!! FIGHTER · ${edition === "full" ? "奥义版" : "无奥义版"}

Windows 解压后双击 Play.cmd。macOS 和 Linux 可以在本目录运行 \`node scripts/play-local.mjs\`。请先安装 Node.js 22.12 或 24 LTS。本地游戏无需安装 npm 依赖。保留启动窗口，Ctrl+C 结束。联机菜单可进入公网服务。

局域网房主运行 start-lan.cmd 或 bash start-lan.sh。项目包在开发仓库 output/editions 下时会自动复用主项目 output/toolchain 中的 JDK 21 和 sbt。移到其他目录时可用 MYGO_TOOLCHAIN 指向该工具目录，或在系统中安装 JDK 21 和 sbt。首次启动会联网安装开发和 JVM 依赖。其他人通过房主提供的网址进入，所有玩家使用同一版协议。关闭房间服务可使用 stop-lan.cmd。

${edition === "full" ? "保留出招和击杀演出。已匹配的镜头取自高清原片，其他镜头使用角色动态原画。" : "关闭大招视频和奥义终结，保留技能、伤害、语音与对战计时。"}
移动和跳跃使用 WASD，J 普攻、K 重击、L 瞬移、U I O 技能、H 变身、P 大招。完整招式请在游戏内打开招式表。

前端项目位于 frontend/src，共享战斗内核位于 frontend/src/game，Scala 联机源码位于 backend/src/main/scala。frontend/dist 是可直接部署的完整网页，也提供此精简项目的唯一一套运行素材。在重新编译前请勿清除它。修改代码后运行 npm ci、npm run check、npm run build，构建脚本会在重建前暂存素材，并从网页目录恢复海报和字体的源码路径。

这是非官方同人项目。原始可编辑美术工程、开发缓存和第三方依赖由开发环境单独保存。
`,
  );
  const archive = join(release, label + ".zip");
  const zip = spawnSync(
    process.env.PYTHON || "python",
    [join(root, "tools/archive_release.py"), folder, archive],
    { stdio: "inherit" },
  );
  if (zip.error) throw zip.error;
  if (zip.status !== 0) throw new Error("Archive failed");
}
