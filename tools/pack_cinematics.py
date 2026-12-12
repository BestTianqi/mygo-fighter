"""Encode verified local replacement clips. Never ship an unreviewed original as a fallback."""
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from hashlib import sha256
import argparse
import json
import subprocess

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


def encode(url, source, metadata, crf, height):
    width = height * 16 // 9
    name = Path(url).name
    entry = metadata[name]
    if entry['status'] != 'ready':
        return dict(source=url, mode="art")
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
    parser.add_argument('--crf', type=float, default=25.5)
    parser.add_argument('--preview', action='store_true', help='Treat pending matches as art')
    args = parser.parse_args()
    metadata = json.loads((args.input/'manifest.json').read_text('utf8'))['clips']
    catalog = json.loads((PUBLIC/'assets.json').read_text('utf8'))
    urls = sorted(set(film_urls(catalog)))
    if not args.preview and any(metadata[Path(url).name]['status'] not in ('ready', 'unmatched') for url in urls):
        raise ValueError('Finish source review before releasing')
    TARGET.mkdir(exist_ok=True, parents=True)
    with ThreadPoolExecutor(max_workers=2) as pool:
        entries = list(pool.map(lambda url: encode(url, args.input, metadata, args.crf, args.height), urls))
    manifest = dict(version=1, crf=args.crf, entries=entries)
    (TARGET/'manifest.json').write_text(json.dumps(manifest, ensure_ascii=False, indent=2)+'\n','utf8')
    used = {Path(e['output']).name for e in entries if e.get('output')}
    for path in TARGET.glob('*.mp4'):
        if path.name not in used:
            path.unlink()
    print('Films',len(used),'Illustrated',len(entries)-len(used),'Bytes',sum(e.get('bytes',0) for e in entries))


if __name__ == "__main__":
    main()
