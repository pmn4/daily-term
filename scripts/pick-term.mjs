#!/usr/bin/env node
/**
 * Pick the next daily term from terms.json with interleaved general + CS/software groups.
 *
 * Usage:
 *   npm run pick-term                              # seed defaults to today's UTC date
 *   npm run pick-term -- --seed 2026-12-28          # reproducible pick for that publish day
 *   npm run pick-term -- --seed 2026-12-10 --list-categories
 *
 * Rules:
 *   - From 2026-12-28, weekday pages alternate general concept → CS/software by manifest history.
 *   - Random within the due group; same --seed (publish date) ⇒ same term that day.
 *   - Skips the category of the most recent manifest entry when another option exists.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { INTERLEAVE_START_DATE, pickTerm } from "./lib/pick-term-core.mjs";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const load = (name) => JSON.parse(fs.readFileSync(path.join(ROOT, name), "utf8"));

function utcToday() {
  return new Date().toISOString().slice(0, 10);
}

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

const opts = parseArgs(process.argv.slice(2));
if (opts.help) {
  console.log("Usage: npm run pick-term [-- --seed <YYYY-MM-DD>] [--list-categories]");
  process.exit(0);
}

const terms = load("terms.json");
const manifest = load("manifest.json");
const generalSlugs = load("general-concept-slugs.json");

const seed = opts.seed !== null ? String(opts.seed) : utcToday();
const result = pickTerm({ terms, manifest, generalSlugs, seed });

if (result.error === "no_unpublished") {
  console.error("pick-term: no unpublished terms left — append more to terms.json");
  process.exit(1);
}
if (result.error) {
  console.error(`pick-term: ${result.error}`);
  process.exit(1);
}

const { pick, meta } = result;
const unpublished = terms.filter(
  (t) => t.published !== true && !manifest.some((e) => e.slug === t.slug)
);

if (opts.listCategories) {
  const counts = {};
  for (const t of unpublished) counts[t.category] = (counts[t.category] ?? 0) + 1;
  for (const [c, n] of Object.entries(counts).sort()) console.error(`  ${c}: ${n}`);
}

console.error(
  `pick-term: ${pick.slug} (${pick.category}); group ${meta.group}` +
    (meta.fellBack ? " (fell back — due group empty)" : "") +
    `; pool ${meta.poolSize}/${meta.unpublishedTotal} unpublished` +
    (meta.latestCategory
      ? `; avoiding last category "${meta.latestCategory}": ${meta.avoidedCategory ? "yes" : "no"}`
      : "") +
    `; interleaved since ${INTERLEAVE_START_DATE}: ${meta.interleavedCount}; seed ${seed}`
);
console.log(JSON.stringify(pick, null, 2));