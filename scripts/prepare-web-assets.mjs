import { existsSync } from "node:fs";
import { createHash } from "node:crypto";
import {
  cp,
  mkdir,
  readFile,
  readdir,
  realpath,
  rm,
  writeFile,
} from "node:fs/promises";
import { join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { mediaUrls, projectEdition, remapFrames } from "./web-catalog.mjs";

const workspace = fileURLToPath(new URL("../", import.meta.url));
const hash = (bytes) => createHash("sha256").update(bytes).digest("hex");
const valid = /^\/media\/[a-f0-9]{20}\.(webp|png|mp3|mp4)$/;
async function loadCatalog(path) {
  const manifest = JSON.parse(await readFile(path, "utf8"));
  if (manifest.version !== 1 || !Array.isArray(manifest.entries))
    throw new Error("Invalid manifest: " + path);
  return manifest.entries;
}
async function checked(file, url, expectedHash, expectedBytes) {
  const bytes = await readFile(file);
  const digest = hash(bytes);
  if (
    !url.startsWith("/media/" + digest.slice(0, 20) + ".") ||
    (expectedHash !== undefined && digest !== expectedHash) ||
    (expectedBytes !== undefined && expectedBytes !== bytes.length)
  )
    throw new Error("Media hash or size mismatch: " + file);
  return bytes;
}

// Published bundles keep one copy of the game media. Only developer checkouts
// have the much larger editable source artwork and the derivative catalogs.
export async function prepareWebAssets(root = workspace, edition = "full") {
  root = await realpath(root);
  const source = join(
    root,
    existsSync(join(root, "edition.json"))
      ? "frontend/dist"
      : "frontend/public",
  );
  const optimized = join(root, "assets/optimized-web");
  const input = JSON.parse(await readFile(join(source, "assets.json"), "utf8"));
  const original = mediaUrls(input);
  for (const url of original)
    if (!valid.test(url)) throw new Error("Invalid media URL: " + url);
  const sources = new Map();
  const replacements = new Map();
  let catalog;
  if (input.edition) {
    if (input.edition !== "full" && input.edition !== "lite")
      throw new Error("Unknown prepared edition");
    const bundle = JSON.parse(
      await readFile(join(root, "edition.json"), "utf8"),
    );
    if (bundle.edition !== input.edition)
      throw new Error("Release edition mismatch");
    for (const [path, name] of Object.entries(bundle.imports ?? {})) {
      if (
        !/^assets\/(?:fonts|ui\/fight-posters)\/[\w-]+\.(?:woff2|webp)$/.test(
          path,
        ) ||
        !/^[\w-]+\.(?:woff2|webp)$/.test(name)
      )
        throw new Error("Invalid bundled import");
      // Preserve user edits when rebuilding an already expanded project.
      if (!existsSync(join(root, path)))
        await cp(join(source, "assets", name), join(root, path));
    }
    catalog = input;
  } else {
    const layouts = await loadCatalog(join(optimized, "manifest.json"));
    const cinema = await loadCatalog(join(optimized, "cinema/manifest.json"));
    const seen = new Set();
    for (const item of [...layouts, ...cinema]) {
      const { source: url, output } = item;
      const movie = url.endsWith(".mp4");
      if (
        !original.has(url) ||
        seen.has(url) ||
        (!movie && !url.endsWith(".webp"))
      )
        throw new Error("Stale or duplicate derivative: " + url);
      seen.add(url);
      await checked(
        join(source, url.slice(1)),
        url,
        item.sourceSha256,
        item.sourceBytes,
      );
      if (movie && item.mode === "art") continue;
      if (
        !valid.test(output) ||
        !output.endsWith(movie ? ".mp4" : ".webp") ||
        output === url ||
        !Number.isSafeInteger(item.bytes) ||
        !item.sha256
      )
        throw new Error("Invalid web derivative for " + url);
      const file = movie
        ? join(optimized, "cinema", output.slice(7))
        : join(optimized, output.slice(1));
      sources.set(output, { file, ...item });
      if (!movie) replacements.set(url, output);
    }
    remapFrames(input, layouts);
    catalog = projectEdition(input, edition, cinema);
    catalog = JSON.parse(
      JSON.stringify(catalog, (_, v) => replacements.get(v) ?? v),
    );
  }
  const published = mediaUrls(catalog);
  await mkdir(join(root, "output"), { recursive: true });
  const parent = await realpath(join(root, "output"));
  if (relative(root, parent) !== "output")
    throw new Error("Unsafe build output");
  const destination = join(parent, "web-public");
  await rm(destination, { recursive: true, force: true });
  await mkdir(join(destination, "media"), { recursive: true });
  for (const file of await readdir(source)) {
    if (!["media", "assets.json", "assets", "index.html"].includes(file))
      await cp(join(source, file), join(destination, file), {
        recursive: true,
      });
  }
  // Copy only the reachable closure once, including in the cinema-free edition.
  for (const url of published) {
    if (
      !valid.test(url) ||
      (catalog.edition === "lite" && url.endsWith(".mp4"))
    )
      throw new Error("Unexpected published media: " + url);
    const row = sources.get(url);
    const bytes = await checked(
      row?.file ?? join(source, url.slice(1)),
      url,
      row?.sha256,
      row?.bytes,
    );
    await writeFile(join(destination, url.slice(1)), bytes);
  }
  await writeFile(join(destination, "assets.json"), JSON.stringify(catalog));
  console.log(
    "Prepared " +
      catalog.edition +
      " edition with " +
      published.size +
      " media files.",
  );
  return destination;
}
if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
)
  await prepareWebAssets();
