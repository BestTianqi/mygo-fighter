"""Encode verified replacements. Mark unmatched footage for the edition publisher."""
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from hashlib import sha256
import argparse
import json
import subprocess
from tempfile import TemporaryDirectory

import imageio_ffmpeg

ROOT = Path(__file__).resolve().parents[1]
PUBLIC = ROOT / "frontend/public"
TARGET = ROOT / "assets/optimized-web/cinema"


def film_urls(data):
    if isinstance(data, dict):
        for item in data.values():
            yield from film_urls(item)
    elif isinstance(data, list):
        for item in data:
            yield from film_urls(item)
    elif isinstance(data, str) and data.startswith("/media/") and data.endswith(".mp4"):
        yield data


def original(url, catalog):
    # Four published clips are 9:16 originals centered inside a 640x360 frame.
    # Preserve their full height and replace only the pillarboxes at build time.
    winner = next((int(cid) for cid, forms in catalog["ultimateFinishes"].items()
                   if forms["normal"].get("video") == url), None)
    if winner not in (10, 11, 13, 14):
        item = dict(source=url, mode="original")
        if winner in (12, 15):
            item["embeddedSubtitles"] = True
        return item
    path = PUBLIC / url[1:]
    filters = (
        "[0:v]split[base][front];"
        "[base]crop=200:112:(iw-200)/2:(ih-112)/2,scale=80:45,"
        "gblur=sigma=5,eq=brightness=-0.20:saturation=0.8,scale=640:360[soft];"
        "[front]crop=202:360:219:0:exact=1[center];"
        "[soft][center]overlay=x=219:y=0:format=yuv444,format=yuv420p,setsar=1"
    )
    with TemporaryDirectory() as directory:
        clip = Path(directory) / "portrait.mp4"
        subprocess.run([
            imageio_ffmpeg.get_ffmpeg_exe(), "-v", "error", "-i", str(path),
            "-filter_complex", filters, "-an", "-sn", "-dn", "-map_metadata", "-1",
            "-c:v", "libx264", "-preset", "slow", "-tune", "animation", "-crf", "15",
            "-threads", "3", "-fps_mode", "passthrough", "-movflags", "+faststart",
            str(clip),
        ], check=True)
        data = clip.read_bytes()
    digest = sha256(data).hexdigest()
    name = digest[:20] + ".mp4"
    (TARGET / name).write_bytes(data)
    return dict(source=url, mode="portrait", output="/media/" + name, sha256=digest,
                bytes=len(data), sourceSha256=sha256(path.read_bytes()).hexdigest(),
                width=640, height=360)


def encode(url, source, metadata, crf, height, catalog):
    width = height * 16 // 9
    name = Path(url).name
    entry = metadata[name]
    if entry['status'] != 'ready':
        return original(url, catalog)
    original = source / "clean" / name
    if not entry.get('segments') or not original.is_file():
        raise ValueError(f'Missing approved film or timing for {name}')
    digest = sha256(original.read_bytes()).hexdigest()
    dest = TARGET / (name + '.tmp.mp4')
    ff = imageio_ffmpeg.get_ffmpeg_exe()
    subprocess.run([ff, '-loglevel', 'error', '-y', '-i', str(original), '-map', '0:v:0',
                    '-an', '-sn', '-dn', '-map_metadata', '-1', '-vf',
                    f'scale={width}:{height}:flags=lanczos,setsar=1', '-c:v', 'libx264',
                    '-threads', '3', '-preset', 'slow', '-tune', 'animation',
                    '-crf', str(crf), '-pix_fmt', 'yuv420p', '-fps_mode', 'passthrough',
                    '-movflags', '+faststart', str(dest)], check=True)
    data = dest.read_bytes()
    key = sha256(data).hexdigest()
    dest.replace(TARGET / (key[:20] + '.mp4'))
    print(name, len(data), flush=True)
    return dict(source=url, mode='film', output='/media/'+key[:20]+'.mp4', sha256=key,
                bytes=len(data), masterSha256=digest, durationMs=entry['durationMs'],
                segments=entry['segments'], width=width, height=height)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--input', type=Path, default=ROOT / 'output/hd63')
    parser.add_argument('--height', type=int, choices=[720, 1080], default=1080)
    parser.add_argument('--crf', type=float, default=28.75)
    parser.add_argument('--preview', action='store_true', help='Keep original clips for pending matches')
    args = parser.parse_args()
    metadata = json.loads((args.input/'manifest.json').read_text('utf8'))['clips']
    catalog = json.loads((PUBLIC/'assets.json').read_text('utf8'))
    urls = sorted(set(film_urls(catalog)))
    if not args.preview and any(metadata[Path(url).name]['status'] not in ('ready', 'unmatched') for url in urls):
        raise ValueError('Finish source review before releasing')
    TARGET.mkdir(exist_ok=True, parents=True)
    with ThreadPoolExecutor(max_workers=2) as pool:
        entries = list(pool.map(lambda url: encode(url, args.input, metadata, args.crf, args.height, catalog), urls))
    manifest = dict(version=1, crf=args.crf, entries=entries)
    (TARGET/'manifest.json').write_text(json.dumps(manifest, ensure_ascii=False, indent=2)+'\n','utf8')
    used = {Path(e['output']).name for e in entries if e.get('output')}
    for path in TARGET.glob('*.mp4'):
        if path.name not in used:
            path.unlink()
    print('Films',len(used),'Unmatched',len(entries)-len(used),'Bytes',sum(e.get('bytes',0) for e in entries))


if __name__ == "__main__":
    main()
