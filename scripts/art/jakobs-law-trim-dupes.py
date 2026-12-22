#!/usr/bin/env python3
"""Trim doubled figures in jakobs-law user-confused / user-surprised exports.

The sheet occasionally keys two adjacent poses into one slice; keep the left figure
and refresh art.json anchors. Run after key-and-export.py for jakobs-law.
"""
import json
import os

import numpy as np
from PIL import Image

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
ART = os.path.join(ROOT, "public", "art", "jakobs-law")
MANIFEST = os.path.join(ART, "art.json")
TARGETS = ("user-confused.webp", "user-surprised.webp")


def trim_left_figure(path: str) -> dict:
    im = Image.open(path).convert("RGBA")
    w, h = im.size
    alpha = np.asarray(im.split()[-1])
    col = (alpha > 24).sum(axis=0)
    lo, hi = int(w * 0.32), int(w * 0.68)
    split = lo + int(np.argmin(col[lo:hi]))
    if col[split] > col.max() * 0.15:
        split = w // 2
    sub = im.crop((0, 0, max(1, split - 2), h))
    bbox = sub.getbbox()
    if not bbox:
        raise RuntimeError(f"empty crop for {path}")
    sub = sub.crop(bbox)
    sw, sh = sub.size
    a2 = np.asarray(sub.split()[-1])
    ys, xs = np.where(a2 > 24)
    foot_y = int(ys.max())
    band = ys >= foot_y - max(10, sh // 16)
    foot_x = int(np.median(xs[band]))
    sub.save(path, quality=85, method=6)
    return {
        "width": sw,
        "height": sh,
        "anchor": {"x": foot_x, "y": foot_y},
        "bytes": os.path.getsize(path),
    }


def main() -> None:
    manifest = json.load(open(MANIFEST, encoding="utf-8"))
    by_file = {a["file"]: a for a in manifest["assets"]}
    for fname in TARGETS:
        fpath = os.path.join(ART, fname)
        by_file[fname].update(trim_left_figure(fpath))
    manifest["totalBytes"] = sum(
        os.path.getsize(os.path.join(ART, a["file"]))
        for a in manifest["assets"]
        if os.path.isfile(os.path.join(ART, a["file"]))
    )
    with open(MANIFEST, "w", encoding="utf-8") as f:
        json.dump(manifest, f, indent=2)
        f.write("\n")
    print("trimmed", ", ".join(TARGETS))


if __name__ == "__main__":
    main()