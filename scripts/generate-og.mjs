#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";

const slug = process.argv[2];
if (!slug) {
  console.error("Usage: node scripts/generate-og.mjs <slug>");
  process.exit(1);
}

const meta = {
  "coyote-time": {
    title: "Coyote Time",
    sub: "Grace after the ledge — jump still counts",
    accent: "#fbbf24",
    art: `<g>
      <rect x="680" y="280" width="420" height="60" rx="6" fill="#1e3a5f"/>
      <rect x="680" y="268" width="280" height="12" fill="#4ade80"/>
      <rect x="780" y="220" width="36" height="36" rx="8" fill="#38bdf8"/>
      <ellipse cx="760" cy="332" rx="50" ry="18" fill="rgba(251,191,36,0.35)"/>
      <text x="720" y="400" fill="#7dd3fc" font-family="monospace" font-size="22">140ms grace</text>
    </g>`,
    bg: ["#0f2744", "#0a1520"],
  },
  hitstop: {
    title: "Hitstop",
    sub: "Freeze frames that sell impact",
    accent: "#fb7185",
    art: `<g>
      <rect x="700" y="200" width="80" height="140" rx="16" fill="#fb7185"/>
      <rect x="880" y="210" width="70" height="130" rx="14" fill="#475569"/>
      <circle cx="790" cy="260" r="55" fill="url(#spark)"/>
      <text x="720" y="400" fill="#fda4af" font-family="monospace" font-size="22">8f freeze</text>
    </g>`,
    bg: ["#3b0f1f", "#0a0306"],
  },
  "impact-frame": {
    title: "Impact Frame",
    sub: "One flash — maximum punch",
    accent: "#f8fafc",
    art: `<g>
      <path d="M720 350 L920 180 L940 200 L750 370Z" fill="#e2e8f0"/>
      <rect x="700" y="420" width="380" height="56" rx="6" fill="#111" stroke="#444"/>
      ${Array.from({ length: 10 })
        .map(
          (_, i) =>
            `<rect x="${718 + i * 34}" y="430" width="26" height="36" rx="2" fill="${i === 6 ? "#fff" : "#333"}"/>`
        )
        .join("")}
    </g>`,
    bg: ["#141820", "#030305"],
  },
};

const m = meta[slug] || {
  title: slug,
  sub: "daily-term",
  accent: "#5eead4",
  art: "",
  bg: ["#0f172a", "#1e293b"],
};

const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");

const svg = `<svg width="1200" height="630" xmlns="http://www.w3.org/2000/svg">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="${m.bg[0]}"/>
      <stop offset="100%" stop-color="${m.bg[1]}"/>
    </linearGradient>
    <radialGradient id="spark" cx="50%" cy="50%" r="50%">
      <stop offset="0%" stop-color="#fff"/>
      <stop offset="100%" stop-color="${m.accent}" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <rect width="1200" height="630" fill="url(#bg)"/>
  <text x="64" y="100" fill="${m.accent}" font-family="system-ui,sans-serif" font-size="26" font-weight="700" letter-spacing="0.14em">DAILY-TERM</text>
  <text x="64" y="280" fill="#f8fafc" font-family="system-ui,sans-serif" font-size="72" font-weight="900">${esc(m.title)}</text>
  <text x="64" y="350" fill="#94a3b8" font-family="system-ui,sans-serif" font-size="30">${esc(m.sub)}</text>
  <text x="64" y="560" fill="#64748b" font-family="system-ui,sans-serif" font-size="22">pmn4.github.io/daily-term</text>
  ${m.art}
</svg>`;

const out = path.join("public", "t", slug, "og.png");
fs.mkdirSync(path.dirname(out), { recursive: true });
await sharp(Buffer.from(svg)).png().toFile(out);
console.log("Wrote", out);