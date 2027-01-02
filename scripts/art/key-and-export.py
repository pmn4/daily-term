#!/usr/bin/env python3
"""Chroma-key, slice, align and export a term art pack.

Usage:  python3 scripts/art/key-and-export.py scripts/art/packs/<slug>.json

Reads raw generated images from art-src/<slug>/, writes WebP assets to
public/art/<slug>/, public/art/<slug>/art.json and docs/art-contact/<slug>.png.
Deterministic: re-running on the same sources gives the same output.
Requires Pillow + numpy only.
"""
import json, math, os, sys
import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageOps

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
Q = 85

# ---------- keying ----------
def key_metric(rgb, key):
    r, g, b = rgb[..., 0], rgb[..., 1], rgb[..., 2]
    if key == "green":
        return g - np.maximum(r, b)
    if key == "magenta":
        return np.minimum(r, b) - g
    raise ValueError(key)

def despill(rgb, key, alpha):
    out = rgb.copy()
    r, g, b = out[..., 0], out[..., 1], out[..., 2]
    if key == "green":
        out[..., 1] = np.minimum(g, np.maximum(r, b))
    else:
        m = np.minimum(r, b)
        spill = np.clip(m - np.maximum(g, 0), 0, None)
        # only neutralise where magenta dominates both R and B (spill), weighted toward edges
        w = np.where(alpha < 250, 1.0, 0.6)
        mask = (r > g + 30) & (b > g + 30)
        out[..., 0] = np.where(mask, r - spill * w * 0.85, r)
        out[..., 2] = np.where(mask, b - spill * w * 0.85, b)
    return np.clip(out, 0, 255)

def key_image(im, key, lo, hi, hard=False, erode=0):
    a = np.asarray(im.convert("RGB")).astype(np.float32)
    d = key_metric(a, key)
    if hard:
        alpha = np.where(d > (lo + hi) / 2, 0, 255).astype(np.float32)
    else:
        alpha = 255 * (1 - np.clip((d - lo) / (hi - lo), 0, 1))
    rgb = despill(a, key, alpha)
    am = Image.fromarray(alpha.astype(np.uint8), "L")
    if erode:
        am = am.filter(ImageFilter.MinFilter(erode * 2 + 1))
    if not hard:
        am = am.filter(ImageFilter.GaussianBlur(0.6)) if erode else am
    # drop tiny speckles: zero alpha < 12
    an = np.asarray(am).astype(np.float32)
    an[an < 12] = 0
    out = np.dstack([rgb, an]).astype(np.uint8)
    return Image.fromarray(out, "RGBA")

def luma_to_alpha(im, color=(0, 0, 0), invert=True, gamma=1.0):
    l = np.asarray(im.convert("L")).astype(np.float32) / 255
    a = (1 - l) if invert else l
    a = np.clip((a - 0.08) / 0.84, 0, 1) ** gamma
    h, w = a.shape
    out = np.zeros((h, w, 4), np.uint8)
    out[..., :3] = color
    out[..., 3] = (a * 255).astype(np.uint8)
    return Image.fromarray(out, "RGBA")

# ---------- slicing ----------
def segments(alpha, axis_len_min=30, gap=6, thresh=20):
    cols = (alpha > thresh).sum(axis=0)
    on = cols > 0
    segs, start, last_on = [], None, None
    for x, v in enumerate(on):
        if v:
            if start is None: start = x
            last_on = x
        elif start is not None and x - last_on > gap:
            segs.append((start, last_on + 1)); start = None
    if start is not None: segs.append((start, last_on + 1))
    return [s for s in segs if s[1] - s[0] >= axis_len_min]

def vertical_segments(alpha, axis_len_min=24, gap=8, thresh=20):
    """Row bands inside a keyed crop (fx-sheet columns with stacked icons)."""
    rows = (alpha > thresh).sum(axis=1)
    on = rows > 0
    segs, start, last_on = [], None, None
    for y, v in enumerate(on):
        if v:
            if start is None: start = y
            last_on = y
        elif start is not None and y - last_on > gap:
            segs.append((start, last_on + 1)); start = None
    if start is not None: segs.append((start, last_on + 1))
    return [s for s in segs if s[1] - s[0] >= axis_len_min]

def brighten_fx_rim(img):
    """Lift midtones and add a warm rim so accept icons read on dark blue."""
    arr = np.asarray(img).astype(np.float32)
    rgb, a = arr[..., :3], arr[..., 3]
    mask = a > 24
    rgb = np.where(mask[..., None], np.clip(rgb * 1.22 + 18, 0, 255), rgb)
    glow = Image.fromarray(a.astype(np.uint8), "L").filter(ImageFilter.MaxFilter(5))
    g = np.asarray(glow).astype(np.float32) / 255
    rim = (g > 0.05) & (a < 40)
    rgb[..., 0] = np.where(rim, np.clip(rgb[..., 0] + 55, 0, 255), rgb[..., 0])
    rgb[..., 1] = np.where(rim, np.clip(rgb[..., 1] + 45, 0, 255), rgb[..., 1])
    rgb[..., 2] = np.where(rim, np.clip(rgb[..., 2] + 25, 0, 255), rgb[..., 2])
    out = np.dstack([rgb, a]).astype(np.uint8)
    return Image.fromarray(out, "RGBA")

def bbox(alpha, thresh=20):
    ys, xs = np.where(alpha > thresh)
    return xs.min(), ys.min(), xs.max() + 1, ys.max() + 1

def remove_small_islands(img, min_px):
    """Zero alpha of connected blobs smaller than min_px (stray particles / fringe)."""
    a = np.asarray(img)[..., 3]
    mask = a > 20
    h, w = mask.shape
    seen = np.zeros_like(mask)
    keep = np.zeros_like(mask)
    sys.setrecursionlimit(10000)
    for y0, x0 in zip(*np.where(mask)):
        if seen[y0, x0]: continue
        stack = [(y0, x0)]; seen[y0, x0] = True; pts = []
        while stack:
            y, x = stack.pop(); pts.append((y, x))
            for dy, dx in ((1,0),(-1,0),(0,1),(0,-1)):
                ny, nx = y+dy, x+dx
                if 0 <= ny < h and 0 <= nx < w and mask[ny, nx] and not seen[ny, nx]:
                    seen[ny, nx] = True; stack.append((ny, nx))
        if len(pts) >= min_px:
            ys, xs = zip(*pts); keep[list(ys), list(xs)] = True
    arr = np.asarray(img).copy()
    # keep soft edge pixels adjacent to kept blobs
    grow = np.asarray(Image.fromarray((keep*255).astype(np.uint8)).filter(ImageFilter.MaxFilter(5))) > 0
    arr[..., 3] = np.where(grow, arr[..., 3], 0)
    return Image.fromarray(arr, "RGBA")

def split_components(img, n):
    """Split a sheet whose poses overlap in x: N largest blobs are figures, smaller blobs join the nearest."""
    from scipy import ndimage
    arr = np.asarray(img)
    mask = arr[..., 3] > 20
    lab, k = ndimage.label(mask, structure=np.ones((3, 3)))
    sizes = ndimage.sum(mask, lab, range(1, k + 1))
    order = np.argsort(sizes)[::-1]
    seeds = [i + 1 for i in order[:n]]
    cents = {sd: ndimage.center_of_mass(mask, lab, sd) for sd in seeds}
    seeds.sort(key=lambda sd: cents[sd][1])  # left to right
    owner = np.zeros(k + 1, int)
    for sd in seeds: owner[sd] = sd
    for i in order[n:]:
        c = ndimage.center_of_mass(mask, lab, i + 1)
        owner[i + 1] = min(seeds, key=lambda sd: (cents[sd][0] - c[0]) ** 2 + (cents[sd][1] - c[1]) ** 2)
    # soft edge pixels (alpha 1..20) go to the owner of the nearest labelled pixel
    dist_idx = ndimage.distance_transform_edt(lab == 0, return_distances=False, return_indices=True)
    nearest = lab[dist_idx[0], dist_idx[1]]
    own = owner[nearest]
    out = []
    for sd in seeds:
        a = arr.copy(); a[..., 3] = np.where(own == sd, a[..., 3], 0)
        out.append(Image.fromarray(a, "RGBA"))
    return out

# ---------- export ----------
def bleed(img):
    """Copy the nearest visible colour into fully transparent pixels so lossy WebP's
    4:2:0 chroma can't smear the old key colour (or black) into the edges."""
    from scipy import ndimage
    a = np.asarray(img).copy()
    vis = a[..., 3] > 0
    if vis.all() or not vis.any():
        return img
    idx = ndimage.distance_transform_edt(~vis, return_distances=False, return_indices=True)
    for c in range(3):
        a[..., c] = np.where(vis, a[..., c], a[..., c][idx[0], idx[1]])
    return Image.fromarray(a, "RGBA")

def save_webp(img, path, lossless=False):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    if img.mode == "RGBA":
        img = bleed(img)
        img.save(path, "WEBP", quality=Q, method=6, lossless=lossless, exact=False, alpha_quality=90)
    else:
        img.save(path, "WEBP", quality=Q, method=6)
    return os.path.getsize(path)

def scale(img, s, pixel=False):
    if s == 1: return img
    w, h = img.size
    return img.resize((round(w * s), round(h * s)), Image.NEAREST if pixel else Image.LANCZOS)

def cover_crop(img, W, H, focus_x=0.5, focus_y=0.5):
    w, h = img.size
    s = max(W / w, H / h)
    img = img.resize((math.ceil(w * s), math.ceil(h * s)), Image.LANCZOS)
    w, h = img.size
    x = int((w - W) * focus_x); y = int((h - H) * focus_y)
    return img.crop((x, y, x + W, y + H))

# ---------- derived variants ----------
def ghost(img, tint=(110, 231, 249)):
    a = np.asarray(img).astype(np.float32)
    l = (0.3 * a[..., 0] + 0.59 * a[..., 1] + 0.11 * a[..., 2]) / 255
    out = np.zeros_like(a)
    for i in range(3):
        out[..., i] = tint[i] * (0.55 + 0.45 * l)
    out[..., 3] = a[..., 3]
    return Image.fromarray(np.clip(out, 0, 255).astype(np.uint8), "RGBA")

def impact_flash(img, threshold=110, invert=False, rim=4):
    """Stark manga impact frame: luminance -> hard B/W with a white rim so the figure
    reads against the inverted (black) flash backdrop. invert=True gives the
    photographic-negative variant for a white flash backdrop."""
    a = np.asarray(img).astype(np.float32)
    l = 0.3 * a[..., 0] + 0.59 * a[..., 1] + 0.11 * a[..., 2]
    bw = np.where(l > threshold, 255.0, 0.0)
    if invert: bw = 255 - bw
    al = a[..., 3]
    hard = np.where(al > 110, 255, 0).astype(np.uint8)
    grown = np.asarray(Image.fromarray(hard).filter(ImageFilter.MaxFilter(rim * 2 + 1))).astype(np.float32)
    rimcol = 0.0 if invert else 255.0
    col = np.where(hard > 0, bw, rimcol)
    out = np.dstack([col, col, col, grown]).astype(np.uint8)
    return Image.fromarray(out, "RGBA")

def impact_flash_opaque(img, threshold=150):
    l = np.asarray(img.convert("L")).astype(np.float32)
    bw = np.where(l > threshold, 0, 255).astype(np.uint8)
    return Image.fromarray(bw, "L").convert("RGB")

# ---------- pack runner ----------
def run(spec_path):
    spec = json.load(open(spec_path))
    slug = spec["slug"]
    src_dir = os.path.join(ROOT, "art-src", slug)
    out_dir = os.path.join(ROOT, "public", "art", slug)
    os.makedirs(out_dir, exist_ok=True)
    assets, previews = [], []

    def emit(img, name, role, anchor=None, extra=None, pixel=False):
        path = os.path.join(out_dir, name + ".webp")
        size = save_webp(img, path, lossless=False)
        rec = {"file": name + ".webp", "role": role, "width": img.size[0], "height": img.size[1], "bytes": size}
        if anchor is not None: rec["anchor"] = {"x": int(anchor[0]), "y": int(anchor[1])}
        if pixel: rec["imageRendering"] = "pixelated"
        if extra: rec.update(extra)
        assets.append(rec); previews.append((name, role, img))
        return rec

    for item in spec["items"]:
        src = Image.open(os.path.join(src_dir, item["src"])).convert("RGB")
        kind = item["kind"]
        pixel = item.get("pixel", False)
        s = item.get("scale", 1)
        if kind == "bg":
            img = src
            if "crop" in item: img = img.crop(tuple(item["crop"]))
            img = scale(img, s)
            emit(img, item["name"], item["role"], extra={k: item[k] for k in ("parallax", "tileX", "notes") if k in item})
            if "flash" in item:
                emit(impact_flash_opaque(img, item["flash"]), item["name"] + "-flash", item["role"] + "-flash",
                     extra={"notes": "hard B/W inverted backdrop for the impact frame"})
        elif kind == "bg-key":
            img = key_image(src, item["key"], *item.get("range", (40, 110)), hard=item.get("hard", False), erode=item.get("erode", 1))
            if "crop" in item: img = img.crop(tuple(item["crop"]))
            if item.get("trimTop", True):
                x0, y0, x1, y1 = bbox(np.asarray(img)[..., 3])
                img = img.crop((0, max(0, y0 - 2), img.size[0], img.size[1]))
            img = scale(img, s, pixel)
            emit(img, item["name"], item["role"], extra={k: item[k] for k in ("parallax", "tileX", "notes") if k in item}, pixel=pixel)
        elif kind == "overlay-luma":
            img = luma_to_alpha(src, tuple(item.get("color", (0, 0, 0))), invert=True)
            img = scale(img, s)
            emit(img, item["name"], item["role"], extra={k: item[k] for k in ("notes",) if k in item})
            if item.get("alsoWhite"):
                w = np.asarray(img).copy(); w[..., :3] = 255
                emit(Image.fromarray(w, "RGBA"), item["name"] + "-white", item["role"], extra={"notes": "white lines for use over the inverted flash"})
        elif kind == "og":
            img = cover_crop(src, 1200, 630, item.get("focusX", 0.5), item.get("focusY", 0.5))
            emit(img, item["name"], "og", extra={"notes": "hero art for the 1200x630 card; title text goes in the left ~45%"})
            jp = os.path.join(out_dir, item["name"] + ".jpg")
            img.save(jp, "JPEG", quality=82, optimize=True, progressive=True)
            assets.append({"file": item["name"] + ".jpg", "role": "og-fallback", "width": 1200, "height": 630, "bytes": os.path.getsize(jp)})
        elif kind == "sheet":
            keyed = key_image(src, item["key"], *item.get("range", (40, 110)), hard=item.get("hard", False), erode=item.get("erode", 1))
            if item.get("minIsland"):
                keyed = remove_small_islands(keyed, item["minIsland"])
            al = np.asarray(keyed)[..., 3]
            names = item["poses"]
            if item.get("split") == "components":
                subs = split_components(keyed, len(names))
            else:
                segs = segments(al, gap=item.get("gap", 6))
                if len(segs) != len(names):
                    raise SystemExit(f"{item['src']}: found {len(segs)} segments, expected {len(names)}: {segs}")
                subs = [keyed.crop((x0, 0, x1, keyed.size[1])) for x0, x1 in segs]
            crops = []
            for sub, nm in zip(subs, names):
                bx0, by0, bx1, by1 = bbox(np.asarray(sub)[..., 3])
                sub = sub.crop((int(bx0), int(by0), int(bx1), int(by1)))
                if item.get("flipX"): sub = ImageOps.mirror(sub)
                a = np.asarray(sub)[..., 3].astype(np.float32)
                ys, xs = np.nonzero(a > 20)
                # anchor: x = centre of mass of the lowest 18% of pixels (feet), y = bottom
                cut = ys.max() - 0.18 * (ys.max() - ys.min())
                foot = xs[ys >= cut]
                ax = float(np.median(foot)) if item.get("anchorFeet", True) else float(xs.mean())
                crops.append((nm, sub, ax, by1, by0))
            # shared canvas: align anchors (feet x, baseline) in all poses
            lefts = [ax for _, _, ax, _, _ in crops]
            rights = [c.size[0] - ax for _, c, ax, _, _ in crops]
            # vertical: grounded poses sit on baseline; airborne poses keep their sheet height offset
            base = max(b for _, _, _, b, _ in crops)
            tops = [base - (b - t) if nm not in item.get("airborne", []) else t for nm, _, _, b, t in crops]
            pad = item.get("pad", 8)
            L = int(math.ceil(max(lefts))) + pad; R = int(math.ceil(max(rights))) + pad
            top = min(tops) - pad
            W, H = L + R, base - top + pad
            anchor = (L, base - top)
            for nm, c, ax, b, t in crops:
                canvas = Image.new("RGBA", (W, H), (0, 0, 0, 0))
                y = (t - top) if nm in item.get("airborne", []) else (base - top) - c.size[1]
                canvas.alpha_composite(c, (int(round(L - ax)), int(y)))
                canvas = scale(canvas, s, pixel)
                anc = (anchor[0] * s, anchor[1] * s)
                prefix = item.get("prefix", "")
                emit(canvas, prefix + nm, "sprite:" + nm, anchor=anc, pixel=pixel,
                     extra={"set": item.get("set", prefix.rstrip('-') or "main")})
                for dv in item.get("derive", {}).get(nm, []):
                    if dv == "ghost":
                        emit(ghost(canvas), prefix + nm + "-ghost", "sprite:" + nm + ":ghost", anchor=anc, pixel=pixel,
                             extra={"set": item.get("set", "main"), "notes": "cyan grace-trail ghost; draw at globalAlpha 0.25-0.5"})
                    if dv == "impact":
                        emit(impact_flash(canvas), prefix + nm + "-impact", "sprite:" + nm + ":impact-frame", anchor=anc,
                             extra={"set": item.get("set", "main"), "notes": "stark hard B/W contact pose with white rim; pair with bg -flash (black). Same canvas + anchor"})
                        emit(impact_flash(canvas, invert=True), prefix + nm + "-impact-neg", "sprite:" + nm + ":impact-frame-negative", anchor=anc,
                             extra={"set": item.get("set", "main"), "notes": "photographic-negative B/W contact pose with black rim; pair with a white/paper flash"})
        elif kind == "fx-sheet":
            keyed = key_image(src, item["key"], *item.get("range", (40, 110)), erode=item.get("erode", 1))
            al = np.asarray(keyed)[..., 3]
            crop_by_name = item.get("cropByName", {})
            row_by_name = item.get("rowByName", {})
            brighten_names = set(item.get("brighten", []))
            names = item["names"]

            def export_fx_crop(nm, sub):
                sub = scale(sub, s)
                if nm in brighten_names:
                    sub = brighten_fx_rim(sub)
                emit(sub, nm, "fx", anchor=(sub.size[0] / 2, sub.size[1] / 2), extra={"notes": "centre anchor; place on contact point"})

            if crop_by_name:
                for nm in names:
                    box = crop_by_name.get(nm)
                    if not box or len(box) != 4:
                        raise SystemExit(f"{item['src']}: cropByName[{nm!r}] must be [x0,y0,x1,y1]")
                    x0, y0, x1, y1 = (int(v) for v in box)
                    sub = keyed.crop((x0, y0, x1, y1))
                    export_fx_crop(nm, sub)
            else:
                segs = segments(al, gap=item.get("gap", 12))
                # merge tiny particle segments into nearest big one
                big = [sg for sg in segs if sg[1] - sg[0] > 60]
                for sg, nm in zip(big, names):
                    x0 = sg[0] - 30; x1 = sg[1] + 30
                    sub = keyed.crop((max(0, x0), 0, min(keyed.size[0], x1), keyed.size[1]))
                    if item.get("splitRows"):
                        vsegs = vertical_segments(np.asarray(sub)[..., 3], gap=item.get("rowGap", 8))
                        if vsegs:
                            row_i = row_by_name.get(nm, item.get("rowIndex", 0))
                            ry0, ry1 = vsegs[min(row_i, len(vsegs) - 1)]
                            sub = sub.crop((0, ry0, sub.size[0], ry1))
                    bx0, by0, bx1, by1 = bbox(np.asarray(sub)[..., 3])
                    sub = sub.crop((int(bx0), int(by0), int(bx1), int(by1)))
                    export_fx_crop(nm, sub)
        elif kind == "sprite":
            keyed = key_image(src, item["key"], *item.get("range", (40, 110)), erode=item.get("erode", 1))
            if item.get("minIsland"): keyed = remove_small_islands(keyed, item["minIsland"])
            bx0, by0, bx1, by1 = bbox(np.asarray(keyed)[..., 3])
            sub = keyed.crop((bx0, by0, bx1, by1))
            sub = scale(sub, s)
            anc = item.get("anchor", "bottomCenter")
            if anc == "topRight":
                al2 = np.asarray(sub)[..., 3] > 128
                band = al2[: max(3, sub.size[1] // 25)]
                anc = (int(np.nonzero(band.any(axis=0))[0].max()), int(np.nonzero(al2.any(axis=1))[0].min()))
            elif anc == "bottomCenter":
                anc = (sub.size[0] / 2, sub.size[1])
            emit(sub, item["name"], item["role"], anchor=tuple(anc),
                 extra={k: item[k] for k in ("notes",) if k in item})

    total = sum(a["bytes"] for a in assets)
    manifest = {"slug": slug, "style": spec.get("style", ""), "generatedBy": "scripts/art/key-and-export.py",
                "totalBytes": total, "assets": assets}
    json.dump(manifest, open(os.path.join(out_dir, "art.json"), "w"), indent=2)
    contact_sheet(slug, previews, total)
    print(f"{slug}: {len(assets)} assets, {total/1024:.0f} KB")

def contact_sheet(slug, previews, total):
    cell = 300
    cols = 5
    rows = math.ceil(len(previews) / cols)
    sheet = Image.new("RGB", (cols * cell, rows * (cell + 24) + 30), (24, 24, 28))
    d = ImageDraw.Draw(sheet)
    d.text((8, 8), f"{slug}  ·  {len(previews)} assets  ·  {total/1024:.0f} KB", fill=(230, 230, 230))
    for i, (nm, role, img) in enumerate(previews):
        cx, cy = (i % cols) * cell, (i // cols) * (cell + 24) + 30
        # checkerboard to expose fringe
        chk = Image.new("RGB", (cell - 8, cell - 8))
        cd = ImageDraw.Draw(chk)
        for y in range(0, cell, 12):
            for x in range(0, cell, 12):
                cd.rectangle([x, y, x + 11, y + 11], fill=(70, 70, 76) if (x // 12 + y // 12) % 2 else (150, 150, 156))
        t = img.copy(); t.thumbnail((cell - 8, cell - 8), Image.NEAREST if "sprite" in role and img.size[1] < 200 else Image.LANCZOS)
        tx = (chk.size[0] - t.size[0]) // 2; ty = (chk.size[1] - t.size[1]) // 2
        if t.mode == "RGBA": chk.paste(t, (tx, ty), t)
        else: chk.paste(t, (tx, ty))
        sheet.paste(chk, (cx + 4, cy + 4))
        d.text((cx + 6, cy + cell - 2), f"{nm} {img.size[0]}x{img.size[1]}", fill=(220, 220, 220))
    p = os.path.join(ROOT, "docs", "art-contact", slug + ".png")
    os.makedirs(os.path.dirname(p), exist_ok=True)
    sheet.save(p, optimize=True)

if __name__ == "__main__":
    for sp in sys.argv[1:]:
        run(sp)
