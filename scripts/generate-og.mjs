#!/usr/bin/env node
/** Generate 1200x630 OG PNG for a term from manifest metadata */
import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";

const slug = process.argv[2];
const title = process.argv[3] || slug;
const accent = process.argv[4] || "#6ee7b7";

const svg = `<svg width="1200" height="630" xmlns="http://www.w3.org/2000/svg">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#0c0e14"/>
      <stop offset="100%" stop-color="#1e293b"/>
    </linearGradient>
  </defs>
  <rect width="1200" height="630" fill="url(#bg)"/>
  <text x="72" y="120" fill="${accent}" font-family="system-ui,sans-serif" font-size="28" font-weight="600" letter-spacing="0.08em">DAILY-TERM</text>
  <text x="72" y="300" fill="#f8fafc" font-family="system-ui,sans-serif" font-size="64" font-weight="700">${title.replace(/&/g, "&amp;").replace(/</g, "&lt;")}</text>
  <text x="72" y="380" fill="#94a3b8" font-family="system-ui,sans-serif" font-size="32">pmn4.github.io/daily-term</text>
</svg>`;

const out = path.join("public", "t", slug, "og.png");
fs.mkdirSync(path.dirname(out), { recursive: true });
await sharp(Buffer.from(svg)).png().toFile(out);
console.log("Wrote", out);