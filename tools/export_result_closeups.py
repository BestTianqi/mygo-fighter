"""Select unmodified episode / game frames for the post-match portraits."""
from pathlib import Path
import argparse
import json
import shutil

from export_selection_closeups import ROOT, export

# Soyo and normal Tomori already have matching masters in cinema/stills.json.
# The other winners use their own still even if both forms share a voice.
# Input schema is the same as export_selection_closeups.SHOTS.
SHOTS = [
    (0, "normal", "M06", 10000, .49, (1088, 612, 70, 40)),
    (2, "penguin", "assets/reference/tomori-penguin-reference.gif",
     9, .51, (256, 144, 8, 10)),
    (3, "normal", "M06", 16500, .50, (1440, 810, 426, 48)),
    (4, "normal", "M06", 9875, .46, (1664, 936, 250, 0)),
    (5, "normal", "M06", 25625, .51, None),
    (5, "stage", "A13", 36250, .51, (1056, 594, 366, 0)),
    (6, "normal", "A12", 5250, .46, (1536, 864, 310, 0)),
    (6, "stage", "A01", 8375, .52, None),
    (7, "normal", "A01", 11250, .53, (1536, 864, 384, 0)),
    (7, "stage", "A01", 4500, .48, (1600, 900, 24, 0)),
    (8, "normal", "M06", 6500, .49, (1568, 882, 10, 188)),
    (8, "stage", "A08", 11625, .54, None),
    (9, "normal", "A08", 23375, .5, (1568, 882, 218, 116)),
    (9, "stage", "A01", 30375, .52, None),
    (10, "normal", "assets/meme-media/arale-story/arale-dream-cutin.mp4",
     36, .50, (352, 198, 392, 112)),
    (11, "normal", "assets/meme-media/mewtype-super-scenes/ritsu-super.mp4",
     84, .51, (480, 270, 208, 188)),
    (12, "normal", "frontend/public/media/2ed3ff2452b9a3e7cc26.mp4",
     4, .49, (352, 198, 236, 38)),
    (13, "normal", "assets/meme-media/research-mewtype/yuno-p.mp4",
     58, .51, (256, 144, 90, 94)),
    (14, "normal", "assets/finish-art/v2/videos/nonoka.mp4",
     53, .50, (192, 108, 224, 62)),
    (15, "normal", "assets/meme-media/selected-ultimate-backgrounds/viola-super.mp4",
     7, .50, (608, 342, 16, 6)),
]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("episodes", type=Path)
    parser.add_argument("--output", type=Path, default=ROOT / "assets/optimized-web/results")
    parser.add_argument("--ffmpeg", default=shutil.which("ffmpeg"))
    args = parser.parse_args()
    if not args.ffmpeg:
        import imageio_ffmpeg
        args.ffmpeg = imageio_ffmpeg.get_ffmpeg_exe()
    entries = []
    args.output.mkdir(exist_ok=True, parents=True)
    for shot in SHOTS:
        entry, image = export(args.ffmpeg, args.episodes, *shot)
        if shot[-1]:
            entry["crop"] = shot[-1]
        (args.output / Path(entry["output"]).name).write_bytes(image)
        entries.append(entry)
    manifest = json.dumps(dict(version=1, entries=entries), ensure_ascii=False, indent=2)
    (args.output / "manifest.json").write_text(manifest + "\n", encoding="utf-8")
    print(f"Exported {len(entries)} shots, {sum(e['bytes'] for e in entries):,} bytes")


if __name__ == "__main__":
    main()
