/** Readable archive/shell labels for general-concept legacy `field` keys. CS fields pass through unchanged. */
const GENERAL_FIELD_LABELS: Record<string, string> = {
  "general-thinking": "Thinking",
  "general-decisions": "Decision-making",
  "general-behavior": "Human behavior",
  "general-science": "Science & technology",
};

export function formatFieldLabel(field: string): string {
  return GENERAL_FIELD_LABELS[field] ?? field;
}