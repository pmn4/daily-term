/** OG card copy — keep in sync with scripts/og-meta.mjs */
export const OG_COPY = {
  "coyote-time": {
    title: "Coyote Time",
    sub: "Grace after the ledge",
    accent: "#fbbf24",
    titleClass: "coyote-title",
  },
  hitstop: {
    title: "Hitstop",
    sub: "Freeze frames · feel the hit",
    accent: "#fb7185",
    titleClass: "hitstop-title",
  },
  "impact-frame": {
    title: "Impact Frame",
    sub: "One flash frame",
    accent: "#f8fafc",
    titleClass: "impact-title",
  },
  "cap-theorem": {
    title: "CAP Theorem",
    sub: "Pick two when the network splits",
    accent: "#2dd4bf",
    titleClass: "cap-title",
  },
  "dark-pattern": {
    title: "Dark Pattern",
    sub: "UI that tricks more than it helps",
    accent: "#c084fc",
    titleClass: "dp-title",
  },
  "exactly-once": {
    title: "Exactly-Once",
    sub: "One side effect per event",
    accent: "#2dd4bf",
    titleClass: "eo-title",
  },
  "phantom-read": {
    title: "Phantom Read",
    sub: "The range query grew a row",
    accent: "#a78bfa",
    titleClass: "pr-title",
  },
  "fitts-law": {
    title: "Fitts's Law",
    sub: "Bigger, closer targets",
    accent: "#2dd4bf",
    titleClass: "fl-title",
  },
  "simpsons-paradox": {
    title: "Simpson's Paradox",
    sub: "The aggregate can lie",
    accent: "#2dd4bf",
    titleClass: "sp-title",
  },
  "postels-law": {
    title: "Postel's Law",
    sub: "Strict out, loose in — until it isn't",
    accent: "#fbbf24",
    titleClass: "pl-title",
  },
  "goodharts-law": {
    title: "Goodhart's Law",
    sub: "When the metric becomes the goal",
    accent: "#fb7185",
    titleClass: "gh-title",
  },
  "at-least-once": {
    title: "At-Least-Once",
    sub: "Retries until ACK — duplicates included",
    accent: "#fb923c",
    titleClass: "alo-title",
  },
  "jakobs-law": {
    title: "Jakob's Law",
    sub: "Users import other sites' habits",
    accent: "#818cf8",
    titleClass: "jl-title",
  },
  "lamport-clocks": {
    title: "Lamport Clocks",
    sub: "Logical order without wall time",
    accent: "#2dd4bf",
    titleClass: "lc-title",
  },
  yagni: {
    title: "YAGNI",
    sub: "Ship today's need — not tomorrow's guess",
    accent: "#34d399",
    titleClass: "yg-title",
  },
  "io-amplification": {
    title: "I/O Amplification",
    sub: "One logical read · many physical ones",
    accent: "#2dd4bf",
    titleClass: "ia-title",
  },
  psychology: {
    title: "Psychology",
    sub: "Attention · emotion · habit",
    accent: "#a78bfa",
    titleClass: "psy-title",
  },
  "exposure-bias": {
    title: "Exposure Bias",
    sub: "You only learn what you already showed",
    accent: "#a78bfa",
    titleClass: "eb-title",
  },
  "decision-theory": {
    title: "Decision Theory",
    sub: "Outcomes · odds · values",
    accent: "#2dd4bf",
    titleClass: "dt-title",
  },
  "leader-election": {
    title: "Leader Election",
    sub: "One coordinator — no dueling writers",
    accent: "#fbbf24",
    titleClass: "le-title",
  },
  "evolutionary-biology": {
    title: "Evolutionary Biology",
    sub: "Traits that left more descendants",
    accent: "#fbbf24",
    titleClass: "evo-title",
  },
  "doherty-threshold": {
    title: "Doherty Threshold",
    sub: "~400 ms · stay in flow",
    accent: "#2dd4bf",
    titleClass: "dt-title",
  },
} as const;

export type OgSlug = keyof typeof OG_COPY;