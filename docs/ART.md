# Art packs: illustrated art + code-driven motion

Each term's demo gets a **pack** of illustrated assets in `public/art/<slug>/`. The art is generated once, then keyed and exported by a script. All motion (timing, easing, parallax, shake, hitstop freezes, flashes) stays in code (GSAP / Motion / canvas). The art never contains baked motion.

```
art-src/<slug>/*.jpg              raw generated images (inputs, committed for reproducibility, not deployed)
scripts/art/packs/<slug>.json     pack spec: which source → which asset, key colour, scale, anchors, derived variants
scripts/art/key-and-export.py     keying + slicing + alignment + WebP export + art.json + contact sheet
scripts/art/preview-scene.py      composes mock scenes from the packs to check that layers and anchors line up
public/art/<slug>/*.webp          deployable assets (served at /daily-term/art/<slug>/…)
public/art/<slug>/art.json        asset manifest (see schema below)
docs/art-contact/<slug>.png       contact sheet (checkerboard, which shows fringe)
docs/art-contact/<slug>-scene*.jpg mock composite scenes
```

## Recipe (per new term)

1. **Pick a theme** that fits the concept (game genre, art movement, medium). Each page gets its own theme on purpose.
2. **Generate** with the image tool (16:9, which comes out as 1280×720 JPEG):
   - **Character sheet in ONE image**: every pose of a character in a single horizontal row, same scale, same baseline, facing the same way, wide gaps. Doing all poses in one image is what keeps the character on-model. Separate generations drift.
   - **Chroma background**: `completely flat solid pure bright green #00FF00` or `pure magenta #FF00FF`, whichever colour isn't in the character's palette. Say "no shadows, no ground, no effects, no text".
   - **Background layers**: the sky is opaque. Far and near layers are drawn in the bottom N% over chroma green so they key to transparent tops.
   - **OG hero**: describe the action in the right 45–50% and calm, low-detail space in the left half for the title. Pass the character sheet as `reference_image_paths` so the hero stays on-model. Say "one single continuous image, no panels, no split" (the first coyote OG came back as a hard two-panel split).
   - Regenerate anything off-model, muddy, generic (bricks, clip-art) or repetitive.
3. Save the sources to `art-src/<slug>/`, then write `scripts/art/packs/<slug>.json` (copy a seed pack).
4. Run `python3 scripts/art/key-and-export.py scripts/art/packs/<slug>.json`, then `python3 scripts/art/preview-scene.py` (add a block for the new slug).
5. **Look at** `docs/art-contact/<slug>.png` and the scene preview. Zoom into edges to check for key-colour fringe. Budget: **≤ ~600 KB of page-loaded assets per term** (OG files excluded, since only unfurlers fetch them).
6. Wire the assets into the demo island. Load them with `new Image()` from `import.meta.env.BASE_URL + "art/<slug>/…"` and read `art.json` for anchors.

Requires only Pillow, numpy and scipy (`pip install pillow numpy scipy`).

### What the script does

- **Key**: per-pixel key dominance. Green uses `G − max(R,B)` and magenta uses `min(R,B) − G`. Alpha ramps linearly between `range[0]` and `range[1]`. `hard: true` makes a binary alpha for pixel art. A 1 px min-filter erode (`erode`) eats JPEG halo.
- **Despill**: green clamps `G ≤ max(R,B)`. Magenta pulls R and B down toward G where both dominate.
- **Island cleanup** (`minIsland`): drops stray blobs smaller than N px.
- **Slice**: by empty column gaps (`gap`), or with `"split": "components"` when poses overlap in x. In that mode the N largest connected blobs are the figures and small blobs join the nearest figure.
- **Align**: every pose in a set shares one canvas. The **anchor** is the feet point: x is the median x of the lowest 18% of the figure's pixels, and y is the baseline. Draw a sprite at `(x − anchor.x·s, y − anchor.y·s)` and poses swap without popping.
- **Bleed**: before the lossy WebP encode, each transparent pixel's RGB is filled with the nearest visible colour. Without that, 4:2:0 chroma would smear the key colour back into edges (seen as a magenta seam on the coyote's tail).
- **Derived variants** (`derive`):
  - `ghost` is a cyan luminance-tinted copy for afterimage/grace trails.
  - `impact` is a hard B/W threshold of the contact pose with a white rim, for use on the black `-flash` backdrop.
  - `impact-neg` is the photographic negative with a black rim.
  - A bg item with `flash: <threshold>` also emits `<name>-flash.webp`, an inverted hard B/W backdrop.
- **Export**: WebP q85 (method 6, alpha q90). OG items are cover-cropped to 1200×630 and also written as `og-hero.jpg` (q82), because some unfurlers still dislike WebP.

### art.json schema

```jsonc
{
  "slug": "hitstop",
  "style": "…one-line style summary…",
  "generatedBy": "scripts/art/key-and-export.py",
  "totalBytes": 605000,
  "assets": [
    { "file": "bg-1-arena.webp", "role": "bg-layer-1", "width": 1152, "height": 648, "bytes": 158000,
      "parallax": 0.0, "tileX": true, "notes": "…" },
    { "file": "attacker-strike.webp", "role": "sprite:strike", "set": "attacker", "width": 386, "height": 389,
      "anchor": { "x": 183, "y": 381 }, "bytes": 27000 },
    { "file": "coyote-run-1.webp", "role": "sprite:run-1", "imageRendering": "pixelated", "anchor": { "x": 101, "y": 195 } },
    { "file": "spark-lg.webp", "role": "fx", "anchor": { "x": 154, "y": 159 } },
    { "file": "og-hero.webp", "role": "og", "width": 1200, "height": 630 }
  ]
}
```

Roles: `bg-layer-N` (1 = farthest), `tile:<name>`, `sprite:<pose>`, `sprite:<pose>:ghost|impact-frame|impact-frame-negative`, `fx`, `fx:<name>`, `og`, `og-fallback`. `parallax` is the scroll factor relative to the camera (0 = fixed, 1 = moves with the world). `imageRendering: "pixelated"` means draw with `ctx.imageSmoothingEnabled = false`, and scale by integer factors where you can.

## Style prompts used (seed packs)

Each prompt below is the exact text sent to the image tool (aspect 16:9).

### coyote-time: 32-bit pixel-art desert canyon at dusk

- **Character sheet** (magenta key):
  > Sprite sheet for a 2D platformer video game, crisp 32-bit era pixel art with clean dark outlines and limited palette. One original character: a small anthropomorphic desert coyote adventurer, sandy-tan fur, big ears, a flowing teal scarf, small brown satchel, white muzzle, expressive eyes. Character shown 8 times in a single horizontal row, evenly spaced with generous empty gaps, all facing right, same size, same scale, feet on the same baseline: 1 idle standing, 2-5 four-frame run cycle (contact, down, passing, up), 6 jump rising with arms up and scarf trailing down, 7 falling with arms flailing and scarf floating up, 8 landing squash with knees bent. Completely flat solid pure magenta #FF00FF background, no ground, no shadows, no text, no labels, no grid.
- **Sky** (opaque, sheet passed as reference):
  > Pixel art parallax background layer for a 2D desert-canyon platformer game, wide horizontal panorama, crisp 32-bit era pixel art matching the reference sprite style. Layer 1 SKY ONLY: dusk sky gradient from deep navy at top through indigo and violet to warm amber and peach near the horizon, a few soft pixel clouds, a large pale setting sun low near the bottom center, scattered tiny stars in the upper navy part. No ground, no mountains, no characters, no text. Must tile horizontally seamlessly.
- **Far mesas** (green key; the first try was a repetitive grid of identical mesas, so I regenerated with "no two shapes the same"):
  > Pixel art parallax background layer for a 2D desert-canyon platformer game at dusk, crisp 32-bit era pixel art, painterly dithering. FAR LAYER: an irregular, varied, natural skyline of distant red-rock canyon country in the bottom 40% of the image: one tall flat-topped mesa on the left, a pair of slender rock spires and arches in the middle, a long low plateau on the right, overlapping in 3 depths with atmospheric perspective (farthest pale lavender, nearest dusty rose-mauve), soft warm sunset rim light on the tops. No two shapes the same, no repetition. Everything above the skyline is completely flat solid pure bright green #00FF00. No sky, no sun, no plants, no characters, no text.
- **Near foliage** (green key):
  > Pixel art parallax foreground layer for a 2D desert-canyon platformer game, crisp 32-bit era pixel art with dark outlines. Layer 3 NEAR FOLIAGE: along the bottom 35% of the image only, a row of dark silhouetted desert plants at dusk: saguaro cacti, agave clusters, dry grass tufts, small rocks, in deep plum and dark teal with subtle warm rim light on top edges. Everything else is a completely flat solid pure bright green #00FF00 background. No ground plane, no sky, no characters, no text. Tile horizontally.
- **Ledge** (green key, OG hero passed as reference; the first two tries came out as bricks):
  > Pixel art game platform asset matching the cliff in the reference image: a side-view chunk of natural red sandstone canyon cliff, irregular faceted rock blocks with warm orange highlights and deep brown shadows, like the cliff in the reference, NOT bricks. The top surface is a perfectly flat, straight, horizontal walkable edge with a crisp light highlight line. The right end is a sheer vertical cliff face with a slight overhang at the top corner. The left edge is cut straight so it can tile. The rock chunk spans from the left edge of the image to about 70% across and fills the lower 60% of the height down to the bottom edge. Completely flat solid pure bright green #00FF00 background everywhere else. Crisp 32-bit pixel art, no characters, no plants, no text.
- **OG hero** (sheet as reference):
  > One single continuous wide pixel-art landscape painting, no panels, no split, no borders: a desert canyon at dusk, the sky is one smooth seamless gradient across the entire width, deep navy at the top-left fading to warm amber at the horizon on the right, faint stars scattered across the whole sky. On the right side a red sandstone cliff ledge ends at a sheer drop; the same sandy-tan coyote adventurer from the reference (teal scarf, satchel) has just run off the cliff edge to the right and hangs in mid-air over the gap, legs still running, with a faint translucent cyan ghost afterimage of him trailing back along the ledge and a glowing cyan dotted line extending past the edge. Distant mesas low along the horizon across the whole width, very dark and low-detail on the left. The character and the cliff are in the right 40% of the image; the left 55% is mostly open sky with a low dark horizon, calm space for a title. Crisp 32-bit pixel art, no text.
- The ghost sprites are derived (`derive: ghost`), not generated.

### hitstop: bold cel-shaded arcade fighter, neon rooftop

- **Attacker sheet** (green key):
  > Character sprite sheet for an original 2D arcade fighting game, bold cel-shaded illustration with thick black ink outlines, vivid saturated colors, dynamic anatomy, full body. One original fighter: a lean athletic martial artist woman, short spiky crimson hair, white headband with long tails, sleeveless hot-pink and white combat gi, black fingerless gloves wrapped in red tape, barefoot with ankle wraps. Shown 3 times in one horizontal row, all facing RIGHT, same size and scale, feet on the same baseline, wide empty gaps between: (1) idle fighting stance bouncing, fists raised; (2) wind-up anticipation, body coiled back, right fist pulled far back at the hip, weight on back foot; (3) strike at contact, full extended straight right punch reaching far to the right, lunging forward, headband tails whipping back. Completely flat solid pure bright green #00FF00 background, no shadows, no ground, no effects, no text.
- **Defender sheet** (magenta key, since the attacker's pink gi rules out magenta for her):
  > Character sprite sheet for an original 2D arcade fighting game, bold cel-shaded illustration with thick black ink outlines, vivid saturated colors, dynamic anatomy, full body. One original fighter: a big burly brawler man, bald head with a dark beard, electric-blue sleeveless vest, navy cargo pants, gold wrist cuffs, heavy boots, a teal sash. Shown 2 times in one horizontal row, both facing LEFT, same size and scale, feet on the same baseline, wide empty gap between: (1) idle guard stance with fists up, facing left; (2) hit recoil, struck hard in the face from the left: head snapped back, upper body bending backward to the right, arms flung out, one foot lifting, grimacing. Completely flat solid pure magenta #FF00FF background, no shadows, no ground, no effects, no text.
- **Arena** (opaque):
  > Background stage for an original 2D arcade fighting game, side view, painterly cel-shaded illustration with strong depth. A neon-lit rooftop arena at night in a rainy futuristic city: a wet reflective concrete floor across the bottom third with puddle reflections of pink and cyan neon, a low railing, rooftop water tanks and AC units in the midground, dense glowing skyscrapers with signs (abstract glyph shapes, no readable text) in the hazy background, magenta and cyan rim lighting, light rain streaks, atmospheric fog. Empty arena floor in the center for two fighters. No characters, no text, no logos.
- **Sparks** (green key):
  > Visual effects sprite sheet for a 2D arcade fighting game: three hit-impact spark bursts in one horizontal row, small, medium and large, with wide gaps. Each is a sharp star-shaped explosive burst with radiating spiky shards, a white-hot core, yellow and orange inner ring, hot pink and magenta outer flares, flying spark particles, bold cel-shaded with clean black-free edges. Completely flat solid pure bright green #00FF00 background, no text.
- **OG hero** (both sheets and the arena as references):
  > Wide hero illustration for a social share card, bold cel-shaded arcade fighting game art with thick ink outlines, matching the reference characters exactly: the crimson-haired martial artist woman in a hot-pink and white gi lands a straight punch on the jaw of the bald bearded brawler in the blue vest; the moment of contact is frozen, a huge white-hot pink and yellow impact spark bursts at the fist, the brawler's head snaps back, sweat droplets suspended in mid-air, on a rainy neon rooftop at night with pink and cyan reflections. Composition: both fighters and the impact sit entirely in the RIGHT 50% of the frame; the LEFT 50% is dark, moody, out-of-focus neon city bokeh with low detail, reserved for title text. No text, no letters, no UI.

### impact-frame: Japanese manga brush ink, sumi-e wash

- **Swordsman sheet** (green key, `split: components` because the swords overlap in x):
  > Animation key-pose sheet in dramatic Japanese manga ink style: bold expressive black brush-ink linework, solid black spot fills, crisp hatching, white paper tones, a single accent of deep crimson on the sash. One original swordsman: a lean young ronin with a tied-back topknot and loose strands of hair, a tattered dark haori over a white kimono, crimson sash, straw sandals, a long katana. Shown 4 times in a horizontal row, all facing RIGHT, same size and scale, feet on the same baseline, generous gaps: (1) idle iaido stance, hand resting on the sheathed sword at the hip, calm; (2) wind-up, crouched low, coiled, gripping the hilt about to draw; (3) strike at contact, explosive horizontal draw-slash with the blade fully extended to the right, body lunging, cloth whipping; (4) follow-through, blade swept past behind, back turned slightly, haori settling. Completely flat solid pure bright green #00FF00 background, no ground, no effects, no text.
- **Backdrop** (opaque; the `-flash` variant is derived):
  > Wide ink-wash backdrop in traditional Japanese sumi-e style for a manga action scene: misty bamboo grove and distant layered mountains dissolving into fog, expressive wet black ink brushwork with soft grey washes and dry-brush texture on warm off-white rice paper, a pale moon, a flat open clearing of ground across the bottom fifth, large empty negative space in the center for a character, high artistic quality, no characters, no text, no seals, no signatures.
- **Smear frame** (green key):
  > Single animation smear frame in Japanese manga ink style: an original young ronin swordsman (topknot, dark tattered haori over white kimono, crimson sash) mid horizontal draw-slash facing right, his body and arms deliberately stretched and distorted into a fast motion smear, multiple ghosted blade arcs fanning out in a wide crescent, the sword becomes a long white crescent ribbon with black ink drybrush streaks trailing behind, limbs elongated with streaking brush strokes. Bold black brush ink, white paper tones. Completely flat solid pure bright green #00FF00 background, no text.
- **Speed lines** (luminance → alpha, black lines on a white background):
  > Manga speed-line overlay effect: dense radial focus lines (concentration lines) drawn in sharp tapering black ink strokes converging toward an empty center, thick at the outer edges and tapering to fine points, irregular lengths and widths, the clear empty oval in the center occupies about 40% of the frame. Pure black ink lines only on a completely flat solid pure white background, no characters, no text.
- **OG hero** (sheet as reference):
  > Wide hero illustration for a social share card in stark manga impact-frame style: the same young ronin swordsman from the reference (topknot, tattered haori, crimson sash) at the instant of a horizontal draw-slash, rendered as an inverted high-contrast impact frame: pure black background, the figure drawn in stark white negative-space shapes with jagged black ink edges, a blinding white crescent blade arc, dense radial black-and-white speed lines bursting from the point of contact, a single crimson accent on the sash, ink splatter. Composition: the swordsman and the burst occupy the RIGHT 50% of the frame; the LEFT 50% is plain solid black with only a few faint thin speed lines, reserved for title text. No text, no letters.

## Rules

- Characters are original. Don't name copyrighted characters, franchises or living artists in prompts, and don't depict real people.
- Never put readable text in the art (generators garble it). Titles are set in HTML or by the OG script.
- Keep content general-audience and unrelated to any private project.
