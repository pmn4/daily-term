/**
 * Shared daily term selection: interleave approved general concepts with CS/software terms.
 */
export const INTERLEAVE_START_DATE = "2026-12-28";

export function loadGeneralSlugSet(generalSlugs) {
  return new Set(generalSlugs);
}

export function isGeneralConcept(slug, generalSet) {
  return generalSet.has(slug);
}

/** Manifest entries on or after interleave start (weekday publishes from this date alternate). */
export function interleavedManifestEntries(manifest, startDate = INTERLEAVE_START_DATE) {
  return manifest.filter((e) => e.date >= startDate);
}

/**
 * Which group is due next: even count since start → general, odd → CS/software.
 */
export function nextPickGroup(manifest, generalSet, startDate = INTERLEAVE_START_DATE) {
  const n = interleavedManifestEntries(manifest, startDate).length;
  if (n % 2 === 0) return "general";
  return "cs";
}

function latestManifestEntry(manifest) {
  let latest = null;
  for (const e of manifest) {
    if (!latest || e.date >= latest.date) latest = e;
  }
  return latest;
}

export function hashString(str) {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

export function mulberry32(a) {
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function filterPool(unpublished, group, generalSet, latestCategory) {
  const inGroup =
    group === "general"
      ? unpublished.filter((t) => isGeneralConcept(t.slug, generalSet))
      : unpublished.filter((t) => !isGeneralConcept(t.slug, generalSet));

  let pool = latestCategory ? inGroup.filter((t) => t.category !== latestCategory) : inGroup;
  let avoided = true;
  if (pool.length === 0) {
    pool = inGroup;
    avoided = false;
  }
  return { pool, avoided, inGroupCount: inGroup.length };
}

/**
 * @returns {{ pick, meta }}
 */
export function pickTerm({
  terms,
  manifest,
  generalSlugs,
  seed,
  startDate = INTERLEAVE_START_DATE,
}) {
  const generalSet = loadGeneralSlugSet(generalSlugs);
  const bySlug = new Map(terms.map((t) => [t.slug, t]));
  const publishedSlugs = new Set(manifest.map((e) => e.slug));

  const unpublished = terms.filter((t) => t.published !== true && !publishedSlugs.has(t.slug));
  if (unpublished.length === 0) {
    return { error: "no_unpublished" };
  }

  let group = nextPickGroup(manifest, generalSet, startDate);
  const latest = latestManifestEntry(manifest);
  const latestCategory = latest ? bySlug.get(latest.slug)?.category ?? null : null;

  let { pool, avoided, inGroupCount } = filterPool(unpublished, group, generalSet, latestCategory);
  let fellBack = false;

  if (inGroupCount === 0) {
    const other = group === "general" ? "cs" : "general";
    const otherPool = filterPool(unpublished, other, generalSet, latestCategory);
    if (otherPool.inGroupCount === 0) {
      return { error: "no_eligible_in_either_group" };
    }
    group = other;
    ({ pool, avoided, inGroupCount } = otherPool);
    fellBack = true;
  }

  const rand = mulberry32(hashString(String(seed)));
  const pick = pool[Math.floor(rand() * pool.length)];

  return {
    pick,
    meta: {
      group,
      poolSize: pool.length,
      unpublishedTotal: unpublished.length,
      inGroupCount,
      latestCategory,
      avoidedCategory: avoided,
      fellBack,
      interleavedCount: interleavedManifestEntries(manifest, startDate).length,
    },
  };
}