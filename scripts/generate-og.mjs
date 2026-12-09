#!/usr/bin/env node
/** Compose social OG PNGs from illustrated og-hero assets + title gradient. */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, "..");

const COPY = {
  "coyote-time": {
    title: "Coyote Time",
    sub: "Grace after the ledge",
    accent: "#fbbf24",
    gradientWidth: 0.52,
  },
  hitstop: {
    title: "Hitstop",
    sub: "Freeze frames · feel the hit",
    accent: "#fb7185",
    gradientWidth: 0.62,
  },
  "impact-frame": {
    title: "Impact Frame",
    sub: "One flash frame",
    accent: "#f8fafc",
    gradientWidth: 0.55,
  },
  "cap-theorem": {
    title: "CAP Theorem",
    sub: "Pick two when the network splits",
    accent: "#2dd4bf",
    gradientWidth: 0.52,
  },
};

const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");

function gradientSvg(widthFrac) {
  const stop = Math.round(widthFrac * 100);
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630">
    <defs>
      <linearGradient id="g" x1="0" y1="0" x2="1" y2="0">
        <stop offset="0%" stop-color="rgba(6,8,14,0.92)"/>
        <stop offset="${stop}%" stop-color="rgba(6,8,14,0.78)"/>
        <stop offset="${Math.min(stop + 12, 95)}%" stop-color="rgba(6,8,14,0.15)"/>
        <stop offset="100%" stop-color="rgba(6,8,14,0)"/>
      </linearGradient>
    </defs>
    <rect width="1200" height="630" fill="url(#g)"/>
  </svg>`);
}

function textSvg(meta) {
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630">
    <text x="56" y="82" fill="${meta.accent}" font-family="system-ui,sans-serif" font-size="26" font-weight="800" letter-spacing="0.16em">DAILY-TERM</text>
    <text x="56" y="248" fill="#fafafa" font-family="system-ui,sans-serif" font-size="76" font-weight="900" letter-spacing="-0.03em">${esc(meta.title)}</text>
    <text x="56" y="312" fill="#94a3b8" font-family="system-ui,sans-serif" font-size="28">${esc(meta.sub)}</text>
    <text x="56" y="592" fill="#64748b" font-family="system-ui,sans-serif" font-size="20">pmn4.github.io/daily-term</text>
  </svg>`);
}

const slug = process.argv[2];
if (!slug) {
  console.error("Usage: node scripts/generate-og.mjs <slug>");
  process.exit(1);
}

const meta = COPY[slug];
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