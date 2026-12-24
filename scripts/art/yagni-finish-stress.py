#!/usr/bin/env python3
"""Keep only the left stressed-developer blob in developer-stress.webp (sheet overlap fix)."""
import json
import os

import numpy as np
from PIL import Image
from scipy import ndimage

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
OUT = os.path.join(ROOT, "public", "art", "yagni")
STRESS = os.path.join(OUT, "developer-stress.webp")
BAL = os.path.join(OUT, "developer-balanced.webp")
ART_JSON = os.path.join(OUT, "art.json")


def main():
    im = Image.open(STRESS).convert("RGBA")
    arr = np.asarray(im)
    mask = arr[..., 3] > 30
    lab, k = ndimage.label(mask)
    sizes = sorted([(i + 1, ndimage.sum(mask, lab, i + 1)) for i in range(k)], key=lambda p: -p[1])
    if len(sizes) < 2:
        return
    # leftmost of the two largest figures
    top2 = sizes[:2]
    left_sid = min(top2, key=lambda p: ndimage.center_of_mass(mask, lab, p[0])[0])[0]
    ys, xs = np.where((lab == left_sid) & mask)
    cropped = im.crop((int(xs.min()), int(ys.min()), int(xs.max()) + 1, int(ys.max()) + 1))
    a = np.asarray(cropped)[..., 3].astype(float)
    ys2, xs2 = np.nonzero(a > 20)
    cut = ys2.max() - 0.18 * (ys2.max() - ys2.min())
    ax = float(np.median(xs2[ys2 >= cut]))
    ay = float(ys2.max())

    bal_im = Image.open(BAL)
    meta = json.load(open(ART_JSON))
    bal_anchor = next(x["anchor"] for x in meta["assets"] if x["file"] == "developer-balanced.webp")
    canvas = Image.new("RGBA", bal_im.size, (0, 0, 0, 0))
    paste_x = int(bal_anchor["x"] - ax)
    paste_y = int(bal_anchor["y"] - ay)
    canvas.alpha_composite(cropped, (paste_x, paste_y))
    canvas.save(STRESS, "WEBP", quality=85, method=6)
    for rec in meta["assets"]:
        if rec["file"] == "developer-stress.webp":
            rec["bytes"] = os.path.getsize(STRESS)
    meta["totalBytes"] = sum(
        os.path.getsize(os.path.join(OUT, a["file"])) for a in meta["assets"] if os.path.isfile(os.path.join(OUT, a["file"]))
    )
    with open(ART_JSON, "w") as f:
        json.dump(meta, f, indent=2)
        f.write("\n")
    print("yagni-finish-stress: cropped to single figure")


if __name__ == "__main__":
    main()