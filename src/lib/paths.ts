/** Normalized base path — Astro `base` may omit a trailing slash. */
export function siteBase(): string {
  const raw = import.meta.env.BASE_URL;
  return raw.endsWith("/") ? raw : `${raw}/`;
}

/** Join a site-relative path to the deploy base (e.g. `archive/` → `/daily-term/archive/`). */
export function withBase(path = ""): string {
  const clean = path.replace(/^\//, "");
  return `${siteBase()}${clean}`;
}