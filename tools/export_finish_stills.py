"""Export the three character close-ups from the reviewed, clean master clips."""
import argparse
import hashlib
import json
from pathlib import Path
import subprocess

ROOT = Path(__file__).resolve().parents[1]
CINEMA = ROOT / "assets/optimized-web/cinema"


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--masters", type=Path, default=ROOT / "output/hd63/clean")
    parser.add_argument("--ffmpeg", default="ffmpeg")
    args = parser.parse_args()
    catalog = json.loads((ROOT / "frontend/public/assets.json").read_text("utf8"))
    rows = []
    # Anon and Tomori need normal portraits distinct from their mascot art.
    # Soyo's close-up follows the clenched fists at the start of her scene.
    for character, frame in [(0, 32), (1, 72), (2, 6)]:
        source = catalog["ultimateFinishes"][str(character)]["normal"]["video"]
        data = subprocess.check_output([
            args.ffmpeg, "-v", "error", "-i", str(args.masters / Path(source).name),
            "-vf", f"select=eq(n\\,{frame})", "-frames:v", "1", "-an",
            "-c:v", "libwebp", "-quality", "91", "-compression_level", "6",
            "-f", "image2pipe", "-",
        ])
        if data[8:12] != b"WEBP":
            raise ValueError(f"Missing frame {frame} in {source}")
        digest = hashlib.sha256(data).hexdigest()
        name = digest[:20] + ".webp"
        (CINEMA / name).write_bytes(data)
        rows.append(dict(character=character, source=source, frame=frame,
                         output="/media/" + name, bytes=len(data), sha256=digest))
    (CINEMA / "stills.json").write_text(
        json.dumps(dict(version=1, entries=rows), indent=2) + "\n", "utf8")


if __name__ == "__main__":
    main()
