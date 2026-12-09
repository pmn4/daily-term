#!/usr/bin/env node
/**
 * Pick the next daily term at random from the backlog in terms.json.
 *
 * Usage:
 *   npm run pick-term                 # random unpublished term
 *   npm run pick-term -- --seed 42    # reproducible pick (same seed + same backlog = same term)
 *   npm run pick-term -- --seed 2026-12-10 --list-categories
 *
 * Rules:
 *   - Only entries with "published": false are eligible.
 *   - Avoids the category of the most recently published manifest entry when
 *     any other category still has unpublished terms (keeps the feed varied).
 *   - Prints the chosen terms.json entry as JSON on stdout; a one-line summary
 *     goes to stderr, so `npm run pick-term | jq .slug` works.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const load = (name) => JSON.parse(fs.readFileSync(path.join(ROOT, name), "utf8"));

function parseArgs(argv) {
  const opts = { seed: null, listCategories: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--seed") opts.seed = argv[++i];
    else if (a.startsWith("--seed=")) opts.seed = a.slice("--seed=".length);
    else if (a === "--list-categories") opts.listCategories = true;
    else if (a === "--help" || a === "-h") opts.help = true;
    else {
      console.error(`pick-term: unknown argument ${a}`);
      process.exit(2);
    }
  }
  if (opts.seed === undefined) {
    console.error("pick-term: --seed needs a value");
    process.exit(2);
  }
  return opts;
}

// Small deterministic PRNG (mulberry32) seeded from a string via FNV-1a.
function hashString(str) {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}
function mulberry32(a) {
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const opts = parseArgs(process.argv.slice(2));
if (opts.help) {
  console.log("Usage: npm run pick-term [-- --seed <value>] [--list-categories]");
  process.exit(0);
}

const terms = load("terms.json");
const manifest = load("manifest.json");
const bySlug = new Map(terms.map((t) => [t.slug, t]));
const publishedSlugs = new Set(manifest.map((e) => e.slug));

const unpublished = terms.filter((t) => t.published !== true && !publishedSlugs.has(t.slug));
if (unpublished.length === 0) {
  console.error("pick-term: no unpublished terms left — append more to terms.json");
  process.exit(1);
}

// Most recent manifest entry: latest date; ties broken by later position in the file.
let latest = null;
for (const e of manifest) if (!latest || e.date >= latest.date) latest = e;
const latestCategory = latest ? bySlug.get(latest.slug)?.category ?? null : null;

let pool = unpublished.filter((t) => t.category !== latestCategory);
let avoided = true;
if (pool.length === 0) {
  pool = unpublished;
  avoided = false;
}

const rand = opts.seed !== null ? mulberry32(hashString(String(opts.seed))) : Math.random;
const pick = pool[Math.floor(rand() * pool.length)];

if (opts.listCategories) {
  const counts = {};
  for (const t of unpublished) counts[t.category] = (counts[t.category] ?? 0) + 1;
  for (const [c, n] of Object.entries(counts).sort()) console.error(`  ${c}: ${n}`);
}

console.error(
  `pick-term: ${pick.slug} (${pick.category}); pool ${pool.length}/${unpublished.length} unpublished` +
    (latestCategory ? `; avoiding last category "${latestCategory}" (${latest.slug}): ${avoided ? "yes" : "no"}` : "") +
    (opts.seed !== null ? `; seed ${opts.seed}` : "")
);
console.log(JSON.stringify(pick, null, 2));
