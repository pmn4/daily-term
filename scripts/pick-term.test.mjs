import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import {
  INTERLEAVE_START_DATE,
  isGeneralConcept,
  loadGeneralSlugSet,
  nextPickGroup,
  pickTerm,
} from "./lib/pick-term-core.mjs";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const load = (name) => JSON.parse(fs.readFileSync(path.join(ROOT, name), "utf8"));

const generalSlugs = load("general-concept-slugs.json");
const generalSet = loadGeneralSlugSet(generalSlugs);

function unpublishedPools(terms, manifest) {
  const publishedSlugs = new Set(manifest.map((e) => e.slug));
  const unpublished = terms.filter((t) => t.published !== true && !publishedSlugs.has(t.slug));
  return {
    general: unpublished.filter((t) => isGeneralConcept(t.slug, generalSet)),
    cs: unpublished.filter((t) => !isGeneralConcept(t.slug, generalSet)),
  };
}

test("next group after first interleave general publish is cs", () => {
  const manifest = load("manifest.json").filter(
    (e) =>
      e.slug !== "exposure-bias" &&
      e.slug !== "decision-theory" &&
      e.slug !== "leader-election" &&
      e.slug !== "evolutionary-biology" &&
      e.slug !== "doherty-threshold"
  );
  assert.equal(nextPickGroup(manifest, generalSet), "cs");
});

test("same seed on same day picks the same slug", () => {
  const terms = JSON.parse(JSON.stringify(load("terms.json")));
  for (const t of terms) {
    if (isGeneralConcept(t.slug, generalSet) && t.slug !== "psychology") {
      t.published = true;
    }
  }
  const manifest = JSON.parse(JSON.stringify(load("manifest.json"))).filter(
    (e) =>
      e.slug !== "psychology" &&
      e.slug !== "exposure-bias" &&
      e.slug !== "decision-theory" &&
      e.slug !== "leader-election" &&
      e.slug !== "evolutionary-biology" &&
      e.slug !== "doherty-threshold"
  );
  const psych = terms.find((t) => t.slug === "psychology");
  if (psych) psych.published = false;
  const a = pickTerm({ terms, manifest, generalSlugs, seed: "2026-12-28" });
  const b = pickTerm({ terms, manifest, generalSlugs, seed: "2026-12-28" });
  assert.equal(a.pick.slug, b.pick.slug);
  assert.equal(a.meta.group, "general");
  assert.equal(a.pick.slug, "psychology");
});

test("interleaved simulation alternates while both pools have terms", () => {
  const terms = JSON.parse(JSON.stringify(load("terms.json")));
  let manifest = JSON.parse(JSON.stringify(load("manifest.json")));
  const groups = [];
  let day = 0;

  for (let i = 0; i < 56; i++) {
    const before = unpublishedPools(terms, manifest);
    const result = pickTerm({ terms, manifest, generalSlugs, seed: `sim-${String(day).padStart(3, "0")}` });
    if (result.error) break;

    if (before.general.length > 0 && before.cs.length > 0 && groups.length > 0) {
      assert.notEqual(
        groups[groups.length - 1],
        result.meta.group,
        `step ${i}: expected alternation`
      );
    }

    groups.push(result.meta.group);
    const { pick } = result;
    const termEntry = terms.find((t) => t.slug === pick.slug);
    termEntry.published = true;
    manifest.push({
      slug: pick.slug,
      term: pick.term,
      date: addDays(INTERLEAVE_START_DATE, day),
      field: pick.field,
      difficulty: pick.difficulty,
      title: pick.term,
      description: pick.hook,
    });
    day += 1;
  }

  const sinceStart = manifest.filter((e) => e.date >= INTERLEAVE_START_DATE);
  const publishedGeneral = sinceStart.filter((e) => isGeneralConcept(e.slug, generalSet)).length;
  assert.equal(publishedGeneral, 28);
});

test("2026-12-30 seed picks decision-theory (general interleave)", () => {
  const terms = load("terms.json");
  const manifest = load("manifest.json").filter(
    (e) =>
      e.slug !== "decision-theory" &&
      e.slug !== "leader-election" &&
      e.slug !== "evolutionary-biology" &&
      e.slug !== "doherty-threshold"
  );
  const dt = terms.find((t) => t.slug === "decision-theory");
  const termsCopy = JSON.parse(JSON.stringify(terms));
  const dtCopy = termsCopy.find((t) => t.slug === "decision-theory");
  if (dtCopy) dtCopy.published = false;
  const result = pickTerm({ terms: termsCopy, manifest, generalSlugs, seed: "2026-12-30" });
  assert.equal(result.meta.group, "general");
  assert.equal(result.pick.slug, "decision-theory");
});

test("2026-12-31 seed picks leader-election (cs interleave)", () => {
  const terms = load("terms.json");
  const manifest = load("manifest.json").filter(
    (e) =>
      e.slug !== "leader-election" &&
      e.slug !== "evolutionary-biology" &&
      e.slug !== "doherty-threshold"
  );
  const termsCopy = JSON.parse(JSON.stringify(terms));
  const le = termsCopy.find((t) => t.slug === "leader-election");
  if (le) le.published = false;
  const result = pickTerm({ terms: termsCopy, manifest, generalSlugs, seed: "2026-12-31" });
  assert.equal(result.meta.group, "cs");
  assert.equal(result.pick.slug, "leader-election");
});

test("2027-01-02 seed picks doherty-threshold (cs interleave)", () => {
  const terms = load("terms.json").filter(
    (t) => t.slug !== "grey-failure" && t.slug !== "straggler-problem"
  );
  const manifest = load("manifest.json").filter((e) => e.slug !== "doherty-threshold");
  const termsCopy = JSON.parse(JSON.stringify(terms));
  const dt = termsCopy.find((t) => t.slug === "doherty-threshold");
  if (dt) dt.published = false;
  const result = pickTerm({ terms: termsCopy, manifest, generalSlugs, seed: "2027-01-02" });
  assert.equal(result.meta.group, "cs");
  assert.equal(result.pick.slug, "doherty-threshold");
});

test("falls back to CS when general pool is empty", () => {
  const terms = JSON.parse(JSON.stringify(load("terms.json")));
  for (const t of terms) {
    if (isGeneralConcept(t.slug, generalSet)) t.published = true;
  }
  const manifest = generalSlugs.map((slug, i) => ({
    slug,
    term: slug,
    date: addDays(INTERLEAVE_START_DATE, i),
    field: "general-thinking",
    difficulty: 1,
    title: slug,
    description: "x",
  }));
  const result = pickTerm({ terms, manifest, generalSlugs, seed: "fallback-cs" });
  assert.equal(result.meta.group, "cs");
  assert.equal(result.meta.fellBack, true);
  assert.ok(!isGeneralConcept(result.pick.slug, generalSet));
});

function addDays(iso, n) {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}