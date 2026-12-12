"""Repack only complete source rectangles. Sprite sizes, pivots and gameplay units never change."""
from collections import defaultdict
from PIL import Image


def frame_catalogs(catalog):
    rectangles = defaultdict(set)

    def visit(value):
        if isinstance(value, dict):
            if isinstance(value.get("atlas"), str):
                for key in ("frames", "actionFrames"):
                    for frame in value.get(key, []):
                        rectangles[value["atlas"]].add(tuple(frame[k] for k in ("x", "y", "w", "h")))
            for item in value.values():
                visit(item)
        elif isinstance(value, list):
            for item in value:
                visit(item)

    visit(catalog)
    return rectangles


def _layout(rectangles, limit):
    rows = []
    points = []
    height = 0
    for rect in rectangles:
        w, h = rect[2] + 8, rect[3] + 8
        row = min((r for r in rows if r[0] + w <= limit and r[2] >= h),
                  key=lambda r: (r[2] - h, -r[0]), default=None)
        if row is None:
            row = [0, height, h]
            rows.append(row)
            height += h
        points.append([*rect, row[0] + 4, row[1] + 4])
        row[0] += w
    return max(r[0] for r in rows), height, points


def pack(image, rectangles):
    if len(rectangles) < 4 or image.width * image.height < 750_000:
        return image, None
    ordered = sorted(rectangles, key=lambda r: (-r[3], -r[2], r[1], r[0]))
    start = max(r[2] for r in ordered) + 8
    candidates = (_layout(ordered, w) for w in range(start, 4097, 24))
    choice = min((c for c in candidates if max(c[:2]) <= 4096),
                 key=lambda c: (c[0]*c[1], abs(c[0]-c[1])), default=None)
    if not choice or choice[0]*choice[1] >= image.width*image.height*.94:
        return image, None
    width, height, points = choice
    result = Image.new("RGBA", (width, height))
    for x, y, w, h, left, top in points:
        if x < 0 or y < 0 or x+w > image.width or y+h > image.height:
            raise ValueError(f"Invalid sprite extent: {x}, {y}, {w}, {h}")
        result.paste(image.crop((x, y, x+w, y+h)), (left, top))
    return result, points
