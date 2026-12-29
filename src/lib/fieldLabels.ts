/** Readable archive/shell labels for general-concept legacy `field` keys. CS fields pass through unchanged. */
const GENERAL_FIELD_LABELS: Record<string, string> = {
  "general-thinking": "Thinking",
  "general-decisions": "Decision-making",
  "general-behavior": "Human behavior",
  "general-science": "Science & technology",
};

/** Legacy manifest `field` keys on CS/software pages → shell meta label. */
const LEGACY_FIELD_LABELS: Record<string, string> = {
  ml: "ML & AI",
  distributed: "Distributed systems",
  databases: "Databases",
  devpractice: "Software practice",
  languages: "Programming languages",
  algorithms: "Algorithms",
  performance: "Performance",
  security: "Security",
  web: "Web",
  ux: "UX",
};

export function formatFieldLabel(field: string): string {
  return GENERAL_FIELD_LABELS[field] ?? LEGACY_FIELD_LABELS[field] ?? field;
}