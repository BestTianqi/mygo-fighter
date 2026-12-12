// Standalone loopback host for the prebuilt client. No npm install required.
import { createReadStream } from "node:fs";
import { stat, realpath } from "node:fs/promises";
import { createServer } from "node:http";
import { spawn } from "node:child_process";
import { extname, join, sep } from "node:path";
import { fileURLToPath } from "node:url";

const base = await realpath(
  fileURLToPath(new URL("../frontend/dist/", import.meta.url)),
);
const types = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css",
  ".js": "text/javascript",
  ".json": "application/json",
  ".webmanifest": "application/manifest+json",
  ".png": "image/png",
  ".webp": "image/webp",
  ".mp3": "audio/mpeg",
  ".mp4": "video/mp4",
  ".woff2": "font/woff2",
  ".txt": "text/plain",
};
const server = createServer(async (req, res) => {
  const fail = (code) => {
    res.writeHead(code);
    res.end();
  };
  if (!["GET", "HEAD"].includes(req.method)) return fail(405);
  const file = req.url.split("?")[0].slice(1) || "index.html";
  if (
    !/^(?:(?:media|assets)\/)?[a-zA-Z0-9._-]+$/.test(file) ||
    !types[extname(file)]
  )
    return fail(404);
  try {
    const path = await realpath(join(base, file));
    if (!path.startsWith(base + sep)) return fail(404);
    const info = await stat(path);
    if (!info.isFile()) return fail(404);
    const size = info.size;
    let start = 0,
      end = size - 1;
    res.setHeader("Content-Type", types[extname(file)]);
    res.setHeader("Accept-Ranges", "bytes");
    const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range ?? "");
    if (range && (range[1] || range[2])) {
      if (range[1]) {
        start = Number(range[1]);
        if (range[2]) end = Math.min(end, Number(range[2]));
      } else start = Math.max(0, size - Number(range[2]));
      if (start > end) {
        res.setHeader("Content-Range", "bytes */" + size);
        return fail(416);
      }
      res.statusCode = 206;
      res.setHeader("Content-Range", `bytes ${start}-${end}/${size}`);
    }
    res.setHeader("Content-Length", end - start + 1);
    if (req.method === "HEAD") return res.end();
    const stream = createReadStream(path, { start, end });
    res.on("close", () => stream.destroy());
    stream.on("error", () => res.destroy()).pipe(res);
  } catch {
    fail(404);
  }
});
server.listen(0, "127.0.0.1", () => {
  const url = "http://127.0.0.1:" + server.address().port + "/?standalone=1";
  console.log(url);
  console.log("Keep this window open. Press Ctrl+C to stop.");
  if (!process.argv.includes("--no-open")) {
    const open =
      process.platform === "win32"
        ? "explorer.exe"
        : process.platform === "darwin"
          ? "open"
          : "xdg-open";
    spawn(open, [url], { windowsHide: true, stdio: "ignore" })
      .on("error", () => console.log("Open the URL above."))
      .unref();
  }
});
