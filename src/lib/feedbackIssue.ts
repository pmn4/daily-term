import type { ManifestEntry } from "./manifest";

/** Canonical live URL on GitHub Pages (not Astro dev/preview hosts). */
export const LIVE_SITE = "https://pmn4.github.io/daily-term";

export function liveTermPageUrl(slug: string) {
  return `${LIVE_SITE}/t/${slug}/`;
}

/** Pre-filled GitHub issue form for page feedback (built at compile time). */
export function buildFeedbackIssueUrl(entry: ManifestEntry) {
  const page = liveTermPageUrl(entry.slug);
  const params = new URLSearchParams();
  params.set("template", "feedback.yml");
  params.set("title", `[${entry.slug}] `);
  params.set("labels", "feedback");
  params.set("term", entry.term);
  params.set("page", page);
  params.set("date", entry.date);
  return `https://github.com/pmn4/daily-term/issues/new?${params.toString()}`;
}