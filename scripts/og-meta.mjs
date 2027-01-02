/** Shared OG card copy + SVG overlays for generate-og and capture-og. */
export const OG_COPY = {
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
  "dark-pattern": {
    title: "Dark Pattern",
    sub: "UI that tricks more than it helps",
    accent: "#c084fc",
    gradientWidth: 0.55,
  },
  "exactly-once": {
    title: "Exactly-Once",
    sub: "One side effect per event",
    accent: "#2dd4bf",
    gradientWidth: 0.52,
  },
  "phantom-read": {
    title: "Phantom Read",
    sub: "The range query grew a row",
    accent: "#a78bfa",
    gradientWidth: 0.52,
  },
  "fitts-law": {
    title: "Fitts's Law",
    sub: "Bigger, closer targets",
    accent: "#2dd4bf",
    gradientWidth: 0.52,
  },
  "simpsons-paradox": {
    title: "Simpson's Paradox",
    sub: "The aggregate can lie",
    accent: "#2dd4bf",
    gradientWidth: 0.52,
  },
  "postels-law": {
    title: "Postel's Law",
    sub: "Strict out, loose in — until it isn't",
    accent: "#fbbf24",
    gradientWidth: 0.52,
  },
  "goodharts-law": {
    title: "Goodhart's Law",
    sub: "When the metric becomes the goal",
    accent: "#fb7185",
    gradientWidth: 0.52,
  },
  "at-least-once": {
    title: "At-Least-Once",
    sub: "Retries until ACK — duplicates included",
    accent: "#fb923c",
    gradientWidth: 0.52,
  },
  "jakobs-law": {
    title: "Jakob's Law",
    sub: "Users import other sites' habits",
    accent: "#818cf8",
    gradientWidth: 0.52,
  },
  "lamport-clocks": {
    title: "Lamport Clocks",
    sub: "Logical order without wall time",
    accent: "#2dd4bf",
    gradientWidth: 0.52,
  },
  yagni: {
    title: "YAGNI",
    sub: "Ship today's need — not tomorrow's guess",
    accent: "#34d399",
    gradientWidth: 0.52,
  },
  "io-amplification": {
    title: "I/O Amplification",
    sub: "One logical read · many physical ones",
    accent: "#2dd4bf",
    gradientWidth: 0.52,
  },
  psychology: {
    title: "Psychology",
    sub: "Attention · emotion · habit",
    accent: "#a78bfa",
    gradientWidth: 0.52,
  },
  "exposure-bias": {
    title: "Exposure Bias",
    sub: "You only learn what you already showed",
    accent: "#a78bfa",
    gradientWidth: 0.52,
  },
  "decision-theory": {
    title: "Decision Theory",
    sub: "Outcomes · odds · values",
    accent: "#2dd4bf",
    gradientWidth: 0.52,
  },
  "leader-election": {
    title: "Leader Election",
    sub: "One coordinator — no dueling writers",
    accent: "#fbbf24",
    gradientWidth: 0.52,
  },
  "evolutionary-biology": {
    title: "Evolutionary Biology",
    sub: "Traits that left more descendants",
    accent: "#fbbf24",
    gradientWidth: 0.52,
  },
  "doherty-threshold": {
    title: "Doherty Threshold",
    sub: "~400 ms · stay in flow",
    accent: "#2dd4bf",
    gradientWidth: 0.52,
  },
};

const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");

export function gradientSvg(widthFrac) {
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

export function textSvg(meta) {
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630">
    <text x="56" y="82" fill="${meta.accent}" font-family="system-ui,sans-serif" font-size="26" font-weight="800" letter-spacing="0.16em">DAILY-TERM</text>
    <text x="56" y="248" fill="#fafafa" font-family="system-ui,sans-serif" font-size="76" font-weight="900" letter-spacing="-0.03em">${esc(meta.title)}</text>
    <text x="56" y="312" fill="#94a3b8" font-family="system-ui,sans-serif" font-size="28">${esc(meta.sub)}</text>
    <text x="56" y="592" fill="#64748b" font-family="system-ui,sans-serif" font-size="20">pmn4.github.io/daily-term</text>
  </svg>`);
}