import { mkdir, readFile, realpath } from "node:fs/promises";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { mediaUrls, projectEdition } from "./web-catalog.mjs";

const root = await realpath(fileURLToPath(new URL("../", import.meta.url)));
const web = join(root, "output/toy-web");
const out = join(root, "output/bilibili-toy");
await mkdir(out, { recursive: true });
for (const dir of [out, web]) {
  if (relative(dir, await realpath(dir)))
    throw new Error("Unexpected link: " + dir);
}
const app = JSON.parse(await readFile(join(web, "assets.json"), "utf8"));
if (app.edition !== "full") throw new Error("Build the full TOY client first");
for (const edition of ["full", "lite"]) {
  const catalog = edition === "full" ? app : projectEdition(app, edition, []);
  const zip = spawnSync(
    process.env.PYTHON || "python",
    [
      join(root, "tools/archive_release.py"),
      web,
      join(out, "MyGO-Fighter-TOY-" + edition + ".zip"),
      "--toy",
      edition,
    ],
    {
      stdio: ["pipe", "inherit", "inherit"],
      input: JSON.stringify({ catalog, urls: [...mediaUrls(catalog)] }),
    },
  );
  if (zip.error) throw zip.error;
  if (zip.status !== 0) throw new Error("TOY ZIP validation failed");
}
