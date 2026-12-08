#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";

const slug = process.argv[2];
if (!slug) {
  console.error("Usage: node scripts/generate-og.mjs <slug>");
  process.exit(1);
}

const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");

const cards = {
  "coyote-time": {
    title: "Coyote Time",
    sub: "Grace after the ledge",
    c1: "#142a4a",
    c2: "#0a1520",
    accent: "#fbbf24",
    art: `<g transform="translate(620,80)">
      <rect x="0" y="180" width="520" height="90" rx="8" fill="#1e3a5f"/>
      <rect x="0" y="168" width="360" height="14" rx="4" fill="#4ade80"/>
      <ellipse cx="120" cy="168" rx="70" ry="24" fill="none" stroke="#fbbf24" stroke-width="5" opacity="0.7"/>
      <rect x="95" y="120" width="50" height="50" rx="6" fill="#22d3ee"/>
      <rect x="103" y="108" width="34" height="18" rx="4" fill="#fde68a"/>
      <text x="20" y="320" fill="#7dd3fc" font-family="ui-monospace,monospace" font-size="28">140ms grace</text>
    </g>`,
  },
  hitstop: {
    title: "Hitstop",
    sub: "Freeze frames · feel the hit",
    c1: "#3b0f1f",
    c2: "#0a0306",
    accent: "#fb7185",
    art: `<g transform="translate(600,70)">
      <rect x="0" y="0" width="260" height="360" rx="16" fill="#1a0810" stroke="#fb7185" stroke-width="3"/>
      <rect x="300" y="0" width="260" height="360" rx="16" fill="#1a0810" stroke="#f43f5e" stroke-width="3"/>
      <text x="90" y="40" fill="#fda4af" font-family="ui-monospace" font-size="22">0f</text>
      <text x="380" y="40" fill="#fda4af" font-family="ui-monospace" font-size="22">12f</text>
      <circle cx="430" cy="180" r="55" fill="url(#spark)"/>
      <rect x="60" y="200" width="70" height="120" rx="18" fill="#be123c"/>
      <rect x="380" y="210" width="60" height="110" rx="14" fill="#475569"/>
    </g>`,
  },
  "impact-frame": {
    title: "Impact Frame",
    sub: "One flash frame",
    c1: "#12161f",
    c2: "#030305",
    accent: "#f8fafc",
    art: `<g transform="translate(580,60)">
      <path d="M40 340 L420 80 L440 110 L80 360Z" fill="#e2e8f0" stroke="#fff" stroke-width="4"/>
      <rect x="20" y="380" width="520" height="70" rx="8" fill="#111" stroke="#555" stroke-width="2"/>
      ${Array.from({ length: 12 })
        .map((_, i) => `<rect x="${36 + i * 42}" y="392" width="32" height="46" rx="3" fill="${i === 7 ? "#fff" : "#333"}"/>`)
        .join("")}
    </g>`,
  },
};

const m = cards[slug];
if (!m) throw new Error(`No OG template for ${slug}`);

const svg = `<svg width="1200" height="630" xmlns="http://www.w3.org/2000/svg">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="${m.c1}"/>
      <stop offset="100%" stop-color="${m.c2}"/>
    </linearGradient>
    <radialGradient id="spark" cx="50%" cy="50%" r="50%">
      <stop offset="0%" stop-color="#fff"/>
      <stop offset="100%" stop-color="${m.accent}" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <rect width="1200" height="630" fill="url(#bg)"/>
  <text x="64" y="88" fill="${m.accent}" font-family="system-ui,sans-serif" font-size="28" font-weight="800" letter-spacing="0.16em">DAILY-TERM</text>
  <text x="64" y="260" fill="#fafafa" font-family="system-ui,sans-serif" font-size="88" font-weight="900" letter-spacing="-0.03em">${esc(m.title)}</text>
  <text x="64" y="330" fill="#94a3b8" font-family="system-ui,sans-serif" font-size="32">${esc(m.sub)}</text>
  <text x="64" y="580" fill="#64748b" font-family="system-ui,sans-serif" font-size="22">pmn4.github.io/daily-term</text>
  ${m.art}
</svg>`;

const out = path.join("public", "t", slug, "og.png");
fs.mkdirSync(path.dirname(out), { recursive: true });
await sharp(Buffer.from(svg)).png().toFile(out);
console.log("Wrote", out);