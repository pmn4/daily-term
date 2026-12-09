#!/usr/bin/env node
/** Compose social OG PNGs from illustrated og-hero assets + title gradient. */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import { OG_COPY, gradientSvg, textSvg } from "./og-meta.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, "..");

const slug = process.argv[2];
if (!slug) {
  console.error("Usage: node scripts/generate-og.mjs <slug>");
  process.exit(1);
}

const meta = OG_COPY[slug];
if (!meta) throw new Error(`No OG copy for ${slug}`);

const artDir = path.join(ROOT, "public", "art", slug);
const heroWebp = path.join(artDir, "og-hero.webp");
const heroJpg = path.join(artDir, "og-hero.jpg");
const heroPath = fs.existsSync(heroWebp) ? heroWebp : heroJpg;
if (!fs.existsSync(heroPath)) {
  throw new Error(`Missing og-hero under public/art/${slug}/`);
}

const base = await sharp(heroPath).resize(1200, 630, { fit: "cover", position: "right" }).png().toBuffer();

const out = path.join(ROOT, "public", "t", slug, "og.png");
fs.mkdirSync(path.dirname(out), { recursive: true });

await sharp(base)
  .composite([
    { input: gradientSvg(meta.gradientWidth), blend: "over" },
    { input: textSvg(meta), blend: "over" },
  ])
  .png()
  .toFile(out);

console.log("Wrote", out);