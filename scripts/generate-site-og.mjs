#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";

const outDir = path.join("public", "og");
fs.mkdirSync(outDir, { recursive: true });

async function write(name, title, subtitle, accent) {
  const svg = `<svg width="1200" height="630" xmlns="http://www.w3.org/2000/svg">
    <defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#0f172a"/><stop offset="100%" stop-color="#134e4a"/>
    </linearGradient></defs>
    <rect width="1200" height="630" fill="url(#g)"/>
    <text x="72" y="200" fill="${accent}" font-family="system-ui,sans-serif" font-size="32" font-weight="600" letter-spacing="0.12em">DAILY-TERM</text>
    <text x="72" y="300" fill="#f8fafc" font-family="system-ui,sans-serif" font-size="56" font-weight="700">${title}</text>
    <text x="72" y="380" fill="#94a3b8" font-family="system-ui,sans-serif" font-size="28">${subtitle}</text>
  </svg>`;
  await sharp(Buffer.from(svg)).png().toFile(path.join(outDir, name));
}

await write("index.png", "daily-term", "One animated CS term per day", "#5eead4");
await write("archive.png", "Archive", "Every explainer, newest first", "#38bdf8");
console.log("Wrote public/og/*.png");