#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import { checkGeneralConceptTermPageCta } from "./lib/term-cta-check.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, "..");

const FIELDS = new Set([
  "games",
  "ux",
  "distributed",
  "languages",
  "compilers",
  "os",
  "networking",
  "databases",
  "security",
  "ml",
  "algorithms",
  "devpractice",
  "web",
  "hardware",
  "general-thinking",
  "general-decisions",
  "general-behavior",
  "general-science",
]);

const CATEGORIES = new Set([
  "distributed-systems",
  "algorithms-data-structures",
  "databases",
  "networking",
  "operating-systems",
  "security",
  "programming-languages",
  "compilers",
  "software-engineering-practice",
  "architecture-design",
  "concurrency",
  "web",
  "ml-ai",
  "hardware-performance",
  "graphics-games",
  "theory",
  "devops-cloud",
  "ux-design",
  "general-concepts",
]);

const REQUIRED_IDS = [
  "dt-definition",
  "dt-origin",
  "dt-example",
  "dt-demo",
  "dt-why",
  "dt-related",
];

function loadJson(name) {
  return JSON.parse(fs.readFileSync(path.join(ROOT, name), "utf8"));
}

function fail(msg) {
  console.error(`CHECK FAIL: ${msg}`);
  process.exitCode = 1;
}

function checkTerms(terms) {
  // Pruned (Dec 2026) to conceptual terms only; the backlog grows by appending terms that pass the bar in AGENTS.md.
  const MIN_TERMS = 50;
  if (terms.length < MIN_TERMS) fail(`terms.json needs ≥${MIN_TERMS} entries (has ${terms.length})`);
  const slugs = new Set();
  let last = null;
  let run = 0;
  terms.forEach((t, i) => {
    for (const k of ["slug", "term", "field", "category", "difficulty", "hook"]) {
      if (t[k] === undefined || t[k] === "") fail(`terms[${i}] missing ${k}`);
    }
    if (!FIELDS.has(t.field)) fail(`invalid field ${t.field}`);
    if (!CATEGORIES.has(t.category)) {
      fail(`invalid category ${t.category} for ${t.slug}`);
    }
    if (typeof t.published !== "boolean") fail(`terms[${i}] ${t.slug} needs boolean published`);
    if (![1, 2, 3].includes(t.difficulty)) fail(`bad difficulty at ${i}`);
    if (slugs.has(t.slug)) fail(`dup slug ${t.slug}`);
    slugs.add(t.slug);
    if (t.field === last) {
      // Approved general-concept backlog uses repeated field tags; only enforce streaks on CS terms.
      if (t.category !== "general-concepts") {
        run++;
        // Seeded launch trio are all games; exempt only that opening run.
        const exemptSeedTrio = i === 2 && run === 3 && terms[0]?.slug === "coyote-time";
        if (run > 2 && !exemptSeedTrio) fail(`>2 consecutive ${t.field} at ${i}`);
      }
    } else {
      last = t.field;
      run = 1;
    }
  });
  const head = ["coyote-time", "hitstop", "impact-frame"];
  head.forEach((s, i) => {
    if (terms[i]?.slug !== s) fail(`first three must be ${head.join(", ")}`);
  });
  checkGeneralConcepts(terms);
  console.log(`terms.json: ${terms.length} entries OK`);
}

function normalizeTermName(s) {
  return s
    .toLowerCase()
    .replace(/['']/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function checkGeneralConcepts(terms) {
  const slugsPath = path.join(ROOT, "general-concept-slugs.json");
  if (!fs.existsSync(slugsPath)) fail("missing general-concept-slugs.json");
  const approved = loadJson("general-concept-slugs.json");
  if (!Array.isArray(approved) || approved.length !== 28) {
    fail("general-concept-slugs.json must list exactly 28 slugs");
  }
  const bySlug = new Map(terms.map((t) => [t.slug, t]));
  const approvedSet = new Set(approved);
  let generalSchemaOk = true;
  for (const slug of approved) {
    const t = bySlug.get(slug);
    if (!t) {
      fail(`general concept slug missing from terms.json: ${slug}`);
      generalSchemaOk = false;
      continue;
    }
    if (t.category !== "general-concepts") {
      fail(`${slug} must use category general-concepts`);
      generalSchemaOk = false;
    }
  }
  if (!generalSchemaOk) return;
  checkGeneralConceptTermPageFiles(approvedSet);
  for (const t of terms) {
    if (t.category === "general-concepts" && !approvedSet.has(t.slug)) {
      fail(`${t.slug} has category general-concepts but is not in general-concept-slugs.json`);
    }
  }
  console.log(`general concepts: ${approved.length} approved slugs OK`);
}

function checkGeneralConceptTermPageFiles(approvedSet) {
  const termsDir = path.join(ROOT, "src", "terms");
  if (!fs.existsSync(termsDir)) return;
  for (const name of fs.readdirSync(termsDir)) {
    if (!name.endsWith(".astro")) continue;
    const slug = name.replace(/\.astro$/, "");
    if (!approvedSet.has(slug)) continue;
    const file = path.join(termsDir, name);
    const src = fs.readFileSync(file, "utf8");
    const msg = checkGeneralConceptTermPageCta(src, slug);
    if (msg) fail(msg);
  }
  console.log("general concept term pages: agent CTA OK");
}

function checkManifest(manifest, terms) {
  const termSlugs = new Set(terms.map((t) => t.slug));
  const approvedGeneral = new Set(loadJson("general-concept-slugs.json"));
  let lastDate = "";
  for (const e of manifest) {
    for (const k of ["slug", "term", "date", "field", "difficulty", "title", "description"]) {
      if (!e[k]) fail(`manifest missing ${k} for ${e.slug}`);
    }
    if (!termSlugs.has(e.slug)) fail(`manifest slug ${e.slug} not in terms.json`);
    const t = terms.find((x) => x.slug === e.slug);
    if (t && t.published !== true) fail(`terms.json must mark ${e.slug} published:true`);
    if (e.date < lastDate) fail("manifest dates must be ascending");
    lastDate = e.date;
    const astro = path.join(ROOT, "src", "terms", `${e.slug}.astro`);
    if (!fs.existsSync(astro)) fail(`missing src/terms/${e.slug}.astro`);
    checkTermAstro(astro, e.slug, { generalSlugSet: approvedGeneral });
    checkOgPublic(e.slug);
  }
  console.log(`manifest.json: ${manifest.length} published OK`);
}

function checkTermAstro(file, slug, { generalSlugSet } = {}) {
  const html = fs.readFileSync(file, "utf8");
  for (const id of REQUIRED_IDS) {
    if (!html.includes(`id="${id}"`)) fail(`${slug} missing #${id}`);
  }
  if (/\b(cdn\.|googleapis|unpkg|jsdelivr)\b/i.test(html)) fail(`${slug} uses CDN`);
  if (generalSlugSet?.has(slug)) {
    const msg = checkGeneralConceptTermPageCta(html, slug);
    if (msg) fail(msg);
  }
}

async function checkOgPublic(slug) {
  const p = path.join(ROOT, "public", "t", slug, "og.png");
  if (!fs.existsSync(p)) fail(`missing public/t/${slug}/og.png`);
  const meta = await sharp(p).metadata();
  if (meta.width !== 1200 || meta.height !== 630) {
    fail(`og.png ${slug} must be 1200x630`);
  }
}

function checkArtPacks(manifest) {
  for (const e of manifest) {
    const artJson = path.join(ROOT, "public", "art", e.slug, "art.json");
    if (!fs.existsSync(artJson)) fail(`missing public/art/${e.slug}/art.json`);
    const ogHero = ["og-hero.webp", "og-hero.jpg"].some((f) =>
      fs.existsSync(path.join(ROOT, "public", "art", e.slug, f))
    );
    if (!ogHero) fail(`missing og-hero asset for ${e.slug}`);
  }
  console.log("Art packs OK for published terms");
}

function checkDistNoArtSrc(distRoot) {
  const bad = path.join(distRoot, "art-src");
  if (fs.existsSync(bad)) fail("dist must not contain art-src/");
  const walk = (dir) => {
    for (const name of fs.readdirSync(dir)) {
      if (name === "art-src") fail("dist must not contain art-src/");
      const p = path.join(dir, name);
      if (fs.statSync(p).isDirectory()) walk(p);
    }
  };
  walk(distRoot);
  console.log("dist/ excludes art-src");
}

async function checkDistOg(manifest) {
  const dist = path.join(ROOT, "dist");
  if (!fs.existsSync(dist)) fail("dist/ missing — build before REQUIRE_DIST_OG check");
  for (const e of manifest) {
    const og = path.join(dist, "t", e.slug, "og.png");
    if (!fs.existsSync(og)) fail(`missing captured dist/t/${e.slug}/og.png (run npm run capture:og)`);
    const meta = await sharp(og).metadata();
    if (meta.width !== 1200 || meta.height !== 630) {
      fail(`dist/t/${e.slug}/og.png must be 1200x630 (got ${meta.width}x${meta.height})`);
    }
  }
  console.log("dist/ captured og.png OK for published terms");
}

async function main() {
  const terms = loadJson("terms.json");
  const manifest = loadJson("manifest.json");
  checkTerms(terms);
  checkManifest(manifest, terms);
  checkArtPacks(manifest);

  const dist = path.join(ROOT, "dist");
  if (fs.existsSync(dist)) {
    checkDistNoArtSrc(dist);
    for (const e of manifest) {
      const page = path.join(dist, "t", e.slug, "index.html");
      if (!fs.existsSync(page)) fail(`dist missing ${page}`);
      const html = fs.readFileSync(page, "utf8");
      if (!html.includes('id="dt-cta"')) fail(`built page ${e.slug} missing dt-cta`);
      if (!html.includes("https://x.com/intent/post")) fail(`built page ${e.slug} missing X intent`);
      if (!html.includes("https://x.com/pnewell4")) fail(`built page ${e.slug} missing @pnewell4 link`);
      checkFeedbackLinkInHtml(html, e);
    }
    console.log("dist/ output OK (CTA + feedback link on published pages)");
  }

  checkTermLayoutCta();

  if (process.env.REQUIRE_DIST_OG === "1") {
    await checkDistOg(manifest);
  }

  if (process.exitCode) process.exit(1);
  console.log("\nAll checks passed.");
}

function checkTermLayoutCta() {
  const layout = path.join(ROOT, "src", "layouts", "TermLayout.astro");
  const src = fs.readFileSync(layout, "utf8");
  if (!src.includes("TermCta")) {
    fail("TermLayout must render TermCta for every term page");
  }
  if (!src.includes("TermFeedback")) {
    fail("TermLayout must render TermFeedback for every term page");
  }
  console.log("TermLayout CTA hook OK");
}

function checkFeedbackLinkInHtml(html, entry) {
  const livePage = `https://pmn4.github.io/daily-term/t/${entry.slug}/`;
  if (!html.includes('id="dt-feedback-link"') || !html.includes("Suggest a fix")) {
    fail(`built page ${entry.slug} missing feedback link`);
  }
  if (!html.includes(`data-term="${entry.slug}"`)) {
    fail(`built page ${entry.slug} feedback link missing data-term`);
  }
  if (!html.includes(`data-page="${livePage}"`)) {
    fail(`built page ${entry.slug} feedback link missing live data-page URL`);
  }
  const encPage = encodeURIComponent(livePage);
  const encTerm = encodeURIComponent(entry.term);
  const titlePrefix = `%5B${entry.slug}%5D`;
  if (!html.includes(encPage) && !html.includes(livePage)) {
    fail(`built page ${entry.slug} feedback href missing encoded page URL`);
  }
  if (!html.includes(encTerm) && !html.includes(entry.term)) {
    fail(`built page ${entry.slug} feedback href missing term param`);
  }
  if (!html.includes(`title=${titlePrefix}`) && !html.includes(`title%3D${titlePrefix}`)) {
    fail(`built page ${entry.slug} feedback href missing [slug] title prefix`);
  }
  if (!html.includes("template=feedback.yml") && !html.includes("template%3Dfeedback.yml")) {
    fail(`built page ${entry.slug} feedback href missing feedback.yml template`);
  }
}

main();