#!/usr/bin/env node
/** Side-by-side old (public) vs new (dist) OG PNGs for review. */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, "..");
const OUT = "/opt/cursor/artifacts";
const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, "manifest.json"), "utf8"));

fs.mkdirSync(OUT, { recursive: true });

for (const { slug } of manifest) {
  const oldP = path.join(ROOT, "public", "t", slug, "og.png");
  const newP = path.join(ROOT, "dist", "t", slug, "og.png");
  const oldBuf = await sharp(oldP).resize(600, 315).png().toBuffer();
  const newBuf = await sharp(newP).resize(600, 315).png().toBuffer();
  const labelH = 36;
  const row = await sharp({
    create: { width: 1200, height: 315 + labelH, channels: 3, background: { r: 12, g: 14, b: 20 } },
  })
    .composite([
      { input: oldBuf, left: 0, top: labelH },
      { input: newBuf, left: 600, top: labelH },
    ])
    .png()
    .toBuffer();
  const out = path.join(OUT, `og-compare-${slug}.png`);
  await sharp(row).toFile(out);
  console.log("Wrote", out);
}

const thumbs = await Promise.all(
  manifest.map(({ slug }) =>
    sharp(path.join(OUT, `og-compare-${slug}.png`)).resize(1200, 351).png().toBuffer()
  )
);
let grid = await sharp({
  create: { width: 1200, height: 351 * manifest.length, channels: 3, background: { r: 8, g: 10, b: 16 } },
}).png().toBuffer();
for (let i = 0; i < thumbs.length; i++) {
  grid = await sharp(grid).composite([{ input: thumbs[i], top: i * 351, left: 0 }]).png().toBuffer();
}
await sharp(grid).toFile(path.join(OUT, "og-compare-all.png"));
console.log("Wrote og-compare-all.png");