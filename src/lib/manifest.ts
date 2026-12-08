import manifest from "../../manifest.json";

export type ManifestEntry = {
  slug: string;
  term: string;
  date: string;
  field: string;
  difficulty: number;
  title: string;
  description: string;
};

export const published: ManifestEntry[] = manifest as ManifestEntry[];

export function sortedPublished(): ManifestEntry[] {
  return [...published].sort((a, b) => a.date.localeCompare(b.date));
}

export function latestTerm(): ManifestEntry {
  const s = sortedPublished();
  return s[s.length - 1];
}

export function neighbors(slug: string): { prev: ManifestEntry | null; next: ManifestEntry | null; entry: ManifestEntry } {
  const s = sortedPublished();
  const i = s.findIndex((e) => e.slug === slug);
  if (i < 0) throw new Error(`Unknown slug in manifest: ${slug}`);
  return {
    entry: s[i],
    prev: i > 0 ? s[i - 1] : null,
    next: i < s.length - 1 ? s[i + 1] : null,
  };
}

export function isPublished(slug: string): boolean {
  return published.some((e) => e.slug === slug);
}