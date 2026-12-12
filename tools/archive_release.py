"""Package a playable source project, or a static ZIP rooted at index.html."""
import argparse
import json
from pathlib import Path
import re
import sys
from zipfile import ZIP_DEFLATED, ZipFile

LIMIT = 50_000_000


def toy_files(root, variant):
    data = json.loads(sys.stdin.buffer.read())
    catalog = data["catalog"]
    if catalog["edition"] != variant:
        raise ValueError("Wrong edition")
    entry = (root / "index.html").read_text("utf-8")
    entry = re.sub(r'\s*<link\s+rel="manifest"[^>]*>', '', entry)
    files = {"index.html": entry.encode(), "assets.json": json.dumps(
        catalog, ensure_ascii=False, separators=(",", ":")).encode()}
    for name in ("favicon.png", "apple-touch-icon.png"):
        files[name] = root / name
    for item in (root / "assets").iterdir():
        if item.suffix not in {".js", ".css", ".webp", ".woff2"}:
            raise ValueError(f"Unexpected web asset {item}")
        files["assets/" + item.name] = item
    for url in data["urls"]:
        if not re.fullmatch(r"/media/[0-9a-f]{20}\.(webp|png|mp3|mp4)", url):
            raise ValueError(f"Unexpected reference {url}")
        if variant == "lite" and url.endswith(".mp4"):
            raise ValueError("Unexpected video in lite")
        files[url[1:]] = root / url[1:]
    files["licenses/noto-serif-sc-OFL.md"] = root / "licenses/noto-serif-sc-OFL.txt"
    for path in re.findall(r'(?:href|src)="([^"]+)"', entry):
        if not path.startswith("./") or path[2:] not in files:
            raise ValueError(f"Invalid relative path {path}")
    return files


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("folder", type=Path)
    parser.add_argument("archive", type=Path)
    parser.add_argument("--toy", choices=["full", "lite"])
    args = parser.parse_args()
    root = args.folder.resolve(strict=True)
    archive = args.archive
    files = toy_files(root, args.toy) if args.toy else {
        p.relative_to(root.parent).as_posix(): p for p in root.rglob("*") if p.is_file()
    }
    tmp = archive.with_suffix(".zip.part")
    try:
        with ZipFile(tmp, "w", ZIP_DEFLATED, compresslevel=6) as out:
            for name, value in sorted(files.items()):
                if isinstance(value, bytes):
                    out.writestr(name, value)
                else:
                    if not value.resolve(strict=True).is_relative_to(root):
                        raise ValueError(f"File outside project {name}")
                    out.write(value, name)
        with ZipFile(tmp) as z:
            if z.testzip() is not None or set(z.namelist()) != set(files):
                raise ValueError("Archive verification failed")
            total = sum(f.file_size for f in z.infolist())
            blocks = sum((f.file_size + 4095) // 4096 * 4096 for f in z.infolist())
            if args.toy:
                index = z.getinfo("index.html").file_size
                if index >= 1_000_000:
                    raise ValueError(f"TOY entry is too large ({index})")
                print("Root index.html", index, "bytes")
            size = tmp.stat().st_size
            if max(total, size) > LIMIT:
                raise ValueError(f"50 MB limit exceeded. ZIP {size}, extracted {total}")
        tmp.replace(archive)
        print(archive.name, len(files), "files,", size, "bytes compressed,",
              total, "bytes extracted,", blocks, "bytes in 4 KiB blocks")
    finally:
        tmp.unlink(missing_ok=True)


if __name__ == "__main__":
    main()
