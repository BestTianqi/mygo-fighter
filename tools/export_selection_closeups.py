"""Export character-select shots from local episodes and the game's existing clips."""

import argparse
import hashlib
import json
from pathlib import Path
import shutil
import subprocess

ROOT = Path(__file__).resolve().parents[1]
DEST = ROOT / "assets/optimized-web/closeups"

# Zero-based frames. The long-form sources are 24000/1001 fps.
# For short clips use a frame selector, regardless of the source frame rate.
# Each crop is width, height, left, top in source pixels. Focus is the eye
# midpoint in the final image, used when the selection panel becomes narrow.
SHOTS = [
    (2, "normal", "A13", 14375, .63, None),
    (2, "penguin", "assets/reference/tomori-penguin-reference.gif",
     1, .53, (256, 144, 8, 26)),
    (3, "normal", "M06", 12000, .44, None),
    (4, "normal", "M06", 3375, .50, None),
    (5, "normal", "M06", 14250, .52, None),
    (6, "normal", "A12", 31500, .50, (1664, 936, 152, 4)),
    (7, "normal", "A08", 29000, .51, None),
    (8, "normal", "M06", 20285, .51, (928, 522, 900, 0)),
    (9, "normal", "A08", 24000, .50, None),
    (10, "normal", "assets/meme-media/recordings/arale-p.mp4",
     40, .51, (448, 252, 116, 58)),
    (11, "normal", "assets/meme-media/selected-ultimate-backgrounds/ritsu-super.mp4",
     57, .52, (544, 306, 72, 36)),
    (12, "normal", "frontend/public/media/2ed3ff2452b9a3e7cc26.mp4",
     54, .50, (448, 252, 148, 34)),
    (13, "normal", "assets/meme-media/selected-ultimate-backgrounds/yuno-super.mp4",
     24, .50, (544, 306, 88, 34)),
    # Restored from research-mewtype/nonoka-p.mp4, frame 40, crop 256:144:258:64.
    (14, "normal", "assets/characters/mewtype/reference/nonoka-selection-restored.png",
     0, .48, None),
    (15, "normal", "assets/meme-media/viola-story/viola-ignition-cutin.mp4",
     71, .50, (512, 288, 24, 32)),
    (5, "stage", "A13", 32500, .50, (1152, 648, 272, 0)),
    (6, "stage", "A13", 29625, .50, (1536, 864, 194, 0)),
    (7, "stage", "A13", 30750, .46, None),
    (8, "stage", "A01", 7500, .50, (1376, 774, 272, 0)),
    (9, "stage", "A13", 36375, .50, (1088, 612, 620, 50)),
]


def episode(folder, key):
    subdir, ext = ("mp4", ".mp4") if key[0] == "M" else ("BanG Dream! Ave Mujica", ".mkv")
    matches = list((folder / subdir).glob(f"* - {key[1:]} (*{ext}"))
    if len(matches) != 1:
        raise ValueError(f"Expected one episode for {key} in {folder / subdir}")
    return matches[0]


def export(ffmpeg, episodes, character, form, key, frame, focus, crop):
    filters = []
    if key.endswith((".mp4", ".gif", ".png")):
        path = ROOT / key
        source = key
        seek = []
        filters.append(f"select=eq(n\\,{frame})")
    else:
        path = episode(episodes, key)
        source = path.relative_to(episodes).as_posix()
        # Allow for millisecond timestamp rounding in Matroska.
        seek = ["-ss", f"{frame * 1001 / 24000 - .001:.6f}"]
    if crop:
        filters.append("crop=" + ":".join(map(str, crop)))
    filters.append("scale=1280:720:flags=lanczos")
    data = subprocess.check_output([
        ffmpeg, "-v", "error", *seek, "-i", str(path), "-map", "0:v:0",
        "-vf", ",".join(filters), "-frames:v", "1", "-c:v", "libwebp",
        "-quality", "88", "-compression_level", "6", "-f", "image2pipe", "-",
    ])
    if data[8:12] != b"WEBP":
        raise ValueError(f"Missing frame {frame} in {source}")
    digest = hashlib.sha256(data).hexdigest()
    entry = dict(character=character, form=form, output=f"/media/{digest[:20]}.webp",
                 sha256=digest, bytes=len(data), focus=focus, source=source, frame=frame)
    return entry, data


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("episodes", type=Path, help="Parent of mp4/ and BanG Dream! Ave Mujica/")
    parser.add_argument("--output", type=Path, default=DEST)
    parser.add_argument("--ffmpeg", default=shutil.which("ffmpeg"))
    args = parser.parse_args()
    if not args.ffmpeg:
        import imageio_ffmpeg
        args.ffmpeg = imageio_ffmpeg.get_ffmpeg_exe()
    shots = [export(args.ffmpeg, args.episodes, *shot) for shot in SHOTS]
    entries = [entry for entry, data in shots]
    total = sum(entry["bytes"] for entry in entries)
    if total > 1_200_000:
        raise ValueError(f"Selection images exceed 1.2 MB ({total} bytes)")
    args.output.mkdir(exist_ok=True, parents=True)
    for entry, data in shots:
        target = args.output / Path(entry["output"]).name
        if not target.exists() or target.read_bytes() != data:
            target.write_bytes(data)
    manifest = json.dumps(dict(version=1, entries=entries), ensure_ascii=False, indent=2)
    (args.output / "manifest.json").write_text(manifest + "\n", encoding="utf-8")
    print(f"Exported {len(shots)} shots, {total:,} bytes")


if __name__ == "__main__":
    main()
