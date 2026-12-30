#!/usr/bin/env python3
"""Compose a mock demo scene from a pack (sanity check that layers + anchors line up).
Usage: python3 scripts/art/preview-scene.py  -> docs/art-contact/<slug>-scene.jpg"""
import json, os
from PIL import Image
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
W, H = 1280, 640

def load(slug, f): return Image.open(os.path.join(ROOT, "public/art", slug, f)).convert("RGBA")
def meta(slug): return {a["file"]: a for a in json.load(open(os.path.join(ROOT, "public/art", slug, "art.json")))["assets"]}
def put(c, slug, f, x, y, s=1.0, m=None):
    im = load(slug, f); a = (m or meta(slug))[f].get("anchor", {"x": 0, "y": 0})
    if s != 1: im = im.resize((round(im.width * s), round(im.height * s)), Image.NEAREST if "coyote" in f else Image.LANCZOS)
    c.alpha_composite(im, (int(x - a["x"] * s), int(y - a["y"] * s)))
def cover(im, w, h, anchor_bottom=True):
    s = max(w / im.width, h / im.height); im = im.resize((round(im.width * s), round(im.height * s)), Image.LANCZOS)
    y = im.height - h if anchor_bottom else 0
    return im.crop((0, y, w, y + h))
def band(im, w, bottom, c, s=1.0):
    s = w / im.width * s; im = im.resize((round(im.width * s), round(im.height * s)), Image.LANCZOS)
    c.alpha_composite(im, (0, bottom - im.height))

out = os.path.join(ROOT, "docs/art-contact")
# coyote-time: layered parallax, ledge, run frames + ghost trail past the lip
c = cover(load("coyote-time", "bg-1-sky.webp"), W, H)
band(load("coyote-time", "bg-2-mesas.webp"), W, 520, c)
band(load("coyote-time", "bg-3-foliage.webp"), W, H, c, 1.0)
floor = 430; lip = 700
put(c, "coyote-time", "ledge.webp", lip, floor, 0.8)
for i, f in enumerate(["coyote-run-2-ghost.webp", "coyote-run-3-ghost.webp"]):
    g = load("coyote-time", f); g.putalpha(g.getchannel("A").point(lambda v: int(v * (0.25 + 0.15 * i))))
    a = meta("coyote-time")[f]["anchor"]; c.alpha_composite(g, (int(560 + 90 * i - a["x"]), int(floor - a["y"])))
put(c, "coyote-time", "coyote-run-4.webp", 790, floor + 10)
c.convert("RGB").save(os.path.join(out, "coyote-time-scene.jpg"), quality=85)

# hitstop: contact moment
c = cover(load("hitstop", "bg-1-arena.webp"), W, H)
floor = 600
put(c, "hitstop", "attacker-strike.webp", 470, floor, 1.0)
put(c, "hitstop", "defender-hit.webp", 860, floor, 1.0)
put(c, "hitstop", "spark-lg.webp", 720, 300, 0.9)
c.convert("RGB").save(os.path.join(out, "hitstop-scene.jpg"), quality=85)

# impact-frame: normal strike and the impact frame side by side
for name, bg, spr, lines in [("impact-frame-scene", "bg-1-inkwash.webp", "ronin-strike.webp", (0, 0, 0)),
                             ("impact-frame-scene-flash", "bg-1-inkwash-flash.webp", "ronin-strike-impact.webp", (255, 255, 255))]:
    c = cover(load("impact-frame", bg), W, H)
    sl = load("impact-frame", "fx-speedlines.webp").resize((W, H), Image.LANCZOS)
    if lines != (0, 0, 0):
        r = Image.new("RGBA", sl.size, lines + (0,)); r.putalpha(sl.getchannel("A")); sl = r
    c.alpha_composite(sl)
    put(c, "impact-frame", spr, 560, 610, 1.3)
    c.convert("RGB").save(os.path.join(out, name + ".jpg"), quality=85)

# cap-theorem: two replicas with partition between
c = cover(load("cap-theorem", "bg-1-datacenter.webp"), W, H)
floor = 580
put(c, "cap-theorem", "replica-idle.webp", 340, floor, 1.0)
put(c, "cap-theorem", "replica-idle.webp", 940, floor, 1.0)
part = load("cap-theorem", "fx-partition.webp")
ps = 0.55
part = part.resize((round(part.width * ps), round(part.height * ps)), Image.LANCZOS)
a = meta("cap-theorem")["fx-partition.webp"]["anchor"]
c.alpha_composite(part, (int(W / 2 - a["x"] * ps), int(floor - 280 - a["y"] * ps)))
c.convert("RGB").save(os.path.join(out, "cap-theorem-scene.jpg"), quality=85)
# dark-pattern: frustrated user amid shame modal FX
c = cover(load("dark-pattern", "bg-1-desk.webp"), W, H)
floor = 560
put(c, "dark-pattern", "user-frustrated.webp", 420, floor, 1.0)
mod = load("dark-pattern", "fx-shame-modal.webp")
ms = 0.45
mod = mod.resize((round(mod.width * ms), round(mod.height * ms)), Image.LANCZOS)
a = meta("dark-pattern")["fx-shame-modal.webp"]["anchor"]
c.alpha_composite(mod, (int(720 - a["x"] * ms), int(200 - a["y"] * ms)))
c.convert("RGB").save(os.path.join(out, "dark-pattern-scene.jpg"), quality=85)
# exactly-once: worker with dedupe shield beside broker
c = cover(load("exactly-once", "bg-1-pipeline.webp"), W, H)
floor = 580
put(c, "exactly-once", "worker-shield.webp", 520, floor, 1.0)
shield = load("exactly-once", "fx-dedupe-shield.webp")
ss = 0.5
shield = shield.resize((round(shield.width * ss), round(shield.height * ss)), Image.LANCZOS)
a = meta("exactly-once")["fx-dedupe-shield.webp"]["anchor"]
c.alpha_composite(shield, (int(820 - a["x"] * ss), int(280 - a["y"] * ss)))
c.convert("RGB").save(os.path.join(out, "exactly-once-scene.jpg"), quality=85)
# at-least-once: dup stack at consumer
c = cover(load("at-least-once", "bg-1-pipeline.webp"), W, H)
floor = 580
put(c, "at-least-once", "worker-dup.webp", 420, floor, 1.0)
dup = load("at-least-once", "fx-dup-stack.webp")
ds = 0.48
dup = dup.resize((round(dup.width * ds), round(dup.height * ds)), Image.LANCZOS)
a = meta("at-least-once")["fx-dup-stack.webp"]["anchor"]
c.alpha_composite(dup, (int(900 - a["x"] * ds), int(260 - a["y"] * ds)))
c.convert("RGB").save(os.path.join(out, "at-least-once-scene.jpg"), quality=85)
# fitts-law: designer reaching toward UI targets
c = cover(load("fitts-law", "bg-1-desk.webp"), W, H)
floor = 560
put(c, "fitts-law", "user-reach.webp", 400, floor, 1.0)
ring = load("fitts-law", "fx-tap-ring.webp")
rs = 0.42
ring = ring.resize((round(ring.width * rs), round(ring.height * rs)), Image.LANCZOS)
a = meta("fitts-law")["fx-tap-ring.webp"]["anchor"]
c.alpha_composite(ring, (int(780 - a["x"] * rs), int(240 - a["y"] * rs)))
c.convert("RGB").save(os.path.join(out, "fitts-law-scene.jpg"), quality=85)
# simpsons-paradox: analyst reacting beside split bars
c = cover(load("simpsons-paradox", "bg-1-office.webp"), W, H)
floor = 560
put(c, "simpsons-paradox", "analyst-paradox.webp", 380, floor, 1.0)
warn = load("simpsons-paradox", "fx-warn.webp")
ws = 0.55
warn = warn.resize((round(warn.width * ws), round(warn.height * ws)), Image.LANCZOS)
a = meta("simpsons-paradox")["fx-warn.webp"]["anchor"]
c.alpha_composite(warn, (int(900 - a["x"] * ws), int(160 - a["y"] * ws)))
c.convert("RGB").save(os.path.join(out, "simpsons-paradox-scene.jpg"), quality=85)
# jakobs-law: designer puzzled then confident at familiar chrome
c = cover(load("jakobs-law", "bg-1-office.webp"), W, H)
floor = 560
put(c, "jakobs-law", "user-confused.webp", 420, floor, 1.0)
q = load("jakobs-law", "fx-question.webp")
qs = 0.48
q = q.resize((round(q.width * qs), round(q.height * qs)), Image.LANCZOS)
a = meta("jakobs-law")["fx-question.webp"]["anchor"]
c.alpha_composite(q, (int(880 - a["x"] * qs), int(200 - a["y"] * qs)))
c.convert("RGB").save(os.path.join(out, "jakobs-law-scene.jpg"), quality=85)
# io-amplification: engineer swarmed by fan-out reads in the vault
c = cover(load("io-amplification", "bg-1-vault.webp"), W, H)
floor = 580
put(c, "io-amplification", "engineer-swarm.webp", 400, floor, 1.0)
fan_name = "fx-fanout.webp" if os.path.isfile(os.path.join(ROOT, "public/art", "io-amplification", "fx-fanout.webp")) else "fx-logical-cube.webp"
fan = load("io-amplification", fan_name)
fs = 0.62
fan = fan.resize((round(fan.width * fs), round(fan.height * fs)), Image.LANCZOS)
a = meta("io-amplification")[fan_name]["anchor"]
c.alpha_composite(fan, (int(880 - a["x"] * fs), int(260 - a["y"] * fs)))
c.convert("RGB").save(os.path.join(out, "io-amplification-scene.jpg"), quality=85)

# exposure-bias: robot highlights one tile while others stay dim
c = cover(load("exposure-bias", "bg-1-lab.webp"), W, H)
floor = 580
put(c, "exposure-bias", "robot-point.webp", 360, floor, 0.95)
spot = load("exposure-bias", "fx-spotlight.webp")
ss = 0.55
spot = spot.resize((round(spot.width * ss), round(spot.height * ss)), Image.LANCZOS)
a = meta("exposure-bias")["fx-spotlight.webp"]["anchor"]
c.alpha_composite(spot, (int(720 - a["x"] * ss), int(200 - a["y"] * ss)))
c.convert("RGB").save(os.path.join(out, "exposure-bias-scene.jpg"), quality=85)

# psychology: desk + focused pose
c = cover(load("psychology", "bg-1-desk.webp"), W, H)
floor = 580
put(c, "psychology", "person-focused.webp", 380, floor, 0.42)
c.convert("RGB").save(os.path.join(out, "psychology-scene.jpg"), quality=85)

# decision-theory: study + comparing pose (pack only; scene jpg not committed unless generated locally)
c = cover(load("decision-theory", "bg-1-study.webp"), W, H)
floor = 580
put(c, "decision-theory", "person-comparing.webp", 380, floor, 0.42)
c.convert("RGB").save(os.path.join(out, "decision-theory-scene.jpg"), quality=85)
print("ok")
