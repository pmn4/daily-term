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
    art: `<g transform="translate(560,55)">
      <rect x="0" y="200" width="500" height="100" rx="10" fill="#1e3a5f"/>
      <path d="M0 200 L420 200 L500 240 L80 240 Z" fill="#166534"/>
      <ellipse cx="110" cy="200" rx="85" ry="28" fill="none" stroke="#fbbf24" stroke-width="6" opacity="0.75"/>
      <rect x="82" y="138" width="56" height="58" rx="8" fill="#22d3ee"/>
      <rect x="92" y="122" width="36" height="22" rx="6" fill="#fde68a"/>
      <rect x="96" y="188" width="18" height="14" rx="4" fill="#0c4a6e"/>
      <rect x="118" y="188" width="18" height="14" rx="4" fill="#0c4a6e"/>
      <circle cx="220" cy="120" r="36" fill="rgba(56,189,248,0.2)" stroke="#38bdf8" stroke-width="2"/>
      <text x="12" y="340" fill="#7dd3fc" font-family="ui-monospace,monospace" font-size="26">140ms grace</text>
    </g>`,
  },
  hitstop: {
    title: "Hitstop",
    sub: "Freeze frames · feel the hit",
    c1: "#3b0f1f",
    c2: "#0a0306",
    accent: "#fb7185",
    art: `<g transform="translate(540,50)">
      <rect x="0" y="0" width="280" height="380" rx="18" fill="#1a0810" stroke="#fb7185" stroke-width="3"/>
      <rect x="320" y="0" width="280" height="380" rx="18" fill="#1a0810" stroke="#f43f5e" stroke-width="3"/>
      <text x="100" y="42" fill="#fda4af" font-family="ui-monospace" font-size="22">0f</text>
      <text x="410" y="42" fill="#fda4af" font-family="ui-monospace" font-size="22">12f</text>
      <circle cx="610" cy="200" r="62" fill="url(#spark)"/>
      <path d="M80 280 L65 340 L85 340 L95 285 Z" fill="#111"/>
      <path d="M110 280 L125 340 L105 340 L95 285 Z" fill="#111"/>
      <path d="M70 220 Q120 200 150 230 L145 290 L75 290 Z" fill="#be123c"/>
      <ellipse cx="108" cy="205" rx="22" ry="24" fill="#ffe4e6"/>
      <path d="M400 290 L385 350 L405 350 L415 295 Z" fill="#111"/>
      <path d="M430 290 L445 350 L425 350 L415 295 Z" fill="#111"/>
      <path d="M390 230 Q440 210 470 240 L465 300 L395 300 Z" fill="#475569"/>
      <ellipse cx="428" cy="215" rx="22" ry="24" fill="#e2e8f0"/>
      <rect x="155" y="248" width="70" height="18" rx="8" fill="#fda4af"/>
      <text x="278" y="200" fill="#fb7185" font-family="system-ui" font-size="28" font-weight="800">VS</text>
    </g>`,
  },
  "impact-frame": {
    title: "Impact Frame",
    sub: "One flash frame",
    c1: "#12161f",
    c2: "#030305",
    accent: "#f8fafc",
    art: `<g transform="translate(520,40)">
      <rect x="0" y="0" width="560" height="320" rx="16" fill="#0a0c12" stroke="#334155" stroke-width="2"/>
      ${Array.from({ length: 10 })
        .map(
          (_, i) =>
            `<path d="M0 ${40 + i * 28} Q200 ${20 + i * 30} 560 ${50 + i * 26}" fill="none" stroke="rgba(255,255,255,0.06)" stroke-width="1.5"/>`
        )
        .join("")}
      <path d="M120 300 L130 220 L150 218 L165 295 Z" fill="#111827"/>
      <path d="M155 300 L145 220 L165 218 L180 295 Z" fill="#111827"/>
      <path d="M125 215 L175 205 L178 250 L128 258 Z" fill="#1e293b"/>
      <circle cx="150" cy="192" r="16" fill="#e2e8f0"/>
      <path d="M175 210 L320 80 L332 100 L190 225 Z" fill="#f8fafc" stroke="#fff" stroke-width="3"/>
      ${Array.from({ length: 12 })
        .map((_, i) => `<rect x="${20 + i * 44}" y="340" width="34" height="50" rx="4" fill="${i === 7 ? "#fff" : "#222"}" stroke="#555" stroke-width="1"/>`)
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