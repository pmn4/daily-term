# daily-term — agent guide

Static Astro site deployed to GitHub Pages at base path `/daily-term/`. No server, no API routes, no third-party CDNs or analytics.

## Layout

| Path | Purpose |
|------|---------|
| `src/terms/<slug>.astro` | **One file per term** — frontmatter props, themed content, required sections, demo island |
| `src/islands/*.tsx` | Optional React islands imported by a term page (colocated demos) |
| `public/t/<slug>/og.png` | Open Graph image **1200×630** PNG |
| `manifest.json` | Published terms only (`slug`, `term`, `date`, `field`, `difficulty`, `title`, `description`) |
| `terms.json` | Running backlog of conceptual terms with a `category` per entry; set `"published": true` when live |
| `general-concept-slugs.json` | Canonical list of 28 approved general-concept slugs (interleaved with CS/software picks from 2026-12-28) |
| `scripts/pick-term.mjs` | `npm run pick-term`: interleaved unpublished term from the backlog |
| `src/pages/t/[slug].astro` | Routes built terms from manifest + glob of `src/terms/*.astro` |
| `src/pages/index.astro` | Redirects to latest manifest entry |
| `src/pages/archive.astro` | Archive list with seen dots |

## Daily-add procedure (only these steps)

1. **Pick the term** — run `npm run pick-term -- --seed <YYYY-MM-DD>` using **today's publish date** as the seed (repeat runs that day stay consistent). From **2026-12-28**, weekday pages **alternate** one approved **general concept** (see `general-concept-slugs.json`, category `general-concepts`) with one **CS/software** backlog term; Monday 2026-12-28 starts with general. The script prints one random **unpublished** entry from the due group, skips the last manifest entry's category when possible, and falls back to the other group if the due one is empty. Build today's page for that term (don't walk the list in order). See [Term backlog and daily pick](#term-backlog-and-daily-pick).
2. **Page** — add `src/terms/<slug>.astro`:
   - Accept `entry`, `prev`, `next` props (copy a seed page).
   - Include `@termData` comment block for hygiene.
   - **General concepts only:** seed pages ship a codebase-audit `agentPrompt` — **delete that prop** (or replace it with a prompt that applies the concept to the reader's decision, argument, or draft). Do not leave a copied audit prompt; `npm run check` fails if you do. If a repo audit genuinely fits, add `cta=codebase-audit` to `@termData`, pass `codebaseAuditCta` on `TermLayout`, and keep a tailored audit prompt (heading and lede match the repo-audit CTA).
   - Required section ids: `dt-definition`, `dt-origin`, `dt-example`, `dt-demo`, `dt-why`, `dt-related`.
   - Interactive demo via `client:visible` island; theme inline in `<style>`.
2b. **Art pack** — build illustrated assets in `public/art/<slug>/` + `art.json` using [`docs/ART.md`](docs/ART.md) (`scripts/art/key-and-export.py`). Wire them into the demo island; **all motion stays in code**. Keep a **fallback** `public/t/<slug>/og.png` at **1200×630** (`node scripts/generate-og.mjs <slug>` from `og-hero`).
3. **OG card** — add `src/islands/og/<Slug>OgCard.tsx` (composition layout for the right 60% at 720×630; no HUD/controls) and register the slug in `src/pages/t/[slug]/og-card/index.astro`. Scene canvas sets `data-dt-og-scene-ready="1"` via `finishOgCardCanvas`; `#og-card-root` sets `data-dt-og-ready="1"` from `OgCardReady` after bundled Inter loads and title fits one line. CI screenshots `/t/<slug>/og-card/` at 1200×630 → `dist/t/<slug>/og.png`. Keep `public/t/<slug>/og.png` as static fallback for local `check` only. PNG text panels should match across CI and local once Inter is bundled (byte size may still differ slightly by OS).
4. **Manifest** — append one object to `manifest.json` (ascending `date`).
5. **Publish flag** — set `"published": true` on that slug in `terms.json`.
6. **Validate** — `npm run check && npm run build && npm run capture:og && REQUIRE_DIST_OG=1 npm run check && npm run check:visual`.
7. **After deploy** — request a **Cringe Bot** UI smoke review of the new page at **1440×900** and **390×844** (full page, CTA visible). Fix any blocking findings the same day before calling the page done.

Nav, archive, root redirect, prev/next, and OG URLs are derived from `manifest.json` — do not edit routing by hand.

## Demo gate (`npm run check:demos`)

Every published page's demo **must opt in** by adding `scripts/demo-gate/hooks/<slug>.mjs`; CI fails a published slug with no hook (only the slugs in `scripts/demo-gate/legacy.json` warn instead — never add a new slug there). The runner (`scripts/demo-gate/run.mjs`; chained into `npm run check:visual`, so `pages.yml` runs it on every PR) drives each hook at widths 320/360/375/390/1440 × DPR 1 and DPR 3 (DPR 3 = touch emulation) and checks every frame for clipped status/HUD text, height changes between states, canvas layout shift, and status text that disagrees with the stage.

Contract for a new demo (a hook is ~30 lines; copy `hooks/dark-pattern.mjs` or `hooks/exactly-once.mjs`):

- Put the status line in `#dt-demo` as `aria-live` text (or add `data-dt-gate` to any HUD/counter element; hook `gated: [selectors]` adds more). Reserve its **maximum** line count so its height never changes, including below 390px.
- Publish stage state as `data-dt-*` on `#dt-demo canvas` (counters, step, mode, in-flight) — the same state the status text is derived from.
- If the canvas draws tappable controls (modal buttons, links, checkboxes), publish their rects each paint as `canvas.dataset.dtHits = JSON.stringify([{id, x, y, w, h}])` in canvas CSS px. The hook taps them with `ctx.tapHit(id)` (real touch/mouse events) and asserts the resulting state: Continue moves exactly one step forward, Back goes backward, nothing cancels by accident.
- Export `invariant({status, data})` (self-contained, runs in the page): return a message when the status contradicts or runs ahead of `data` (counters, step, outcome). Use `ctx.expectStatusClause({strip, match, what})` to require that, after a settled run, the status *names* what happened (e.g. the lost event) instead of only repeating counters.
- `canvasMayShift: "reason"` exempts a demo from the canvas shift check and prints a warning; use it only with a reason and a plan to remove it.

## Term backlog and daily pick

`terms.json` is the running list of terms. It has two **pick groups**:

- **General concepts** — exactly the slugs in `general-concept-slugs.json` (`category`: `general-concepts`). These are pre-approved; do not remove them for being broad. Editorial rules below under [General-concept pages](#general-concept-pages).
- **CS/software** — everything else. The backlog should keep covering **computer science and software engineering**, not mostly games.

Each entry has `slug`, `term`, `field` (legacy), `category`, `difficulty` (1–3), `hook` (one-line definition) and `published`.

**Categories** (`npm run check` rejects anything else): `distributed-systems`, `algorithms-data-structures`, `databases`, `networking`, `operating-systems`, `security`, `programming-languages`, `compilers`, `software-engineering-practice`, `architecture-design`, `concurrency`, `web`, `ml-ai`, `hardware-performance`, `graphics-games`, `theory`, `devops-cloud`, `ux-design`, **`general-concepts`**.

**Pick:**

```bash
npm run pick-term -- --seed 2026-12-28    # use the publish date as seed (required for same-day consistency)
npm run pick-term -- --list-categories   # also print unpublished counts per category (stderr)
```

- **Interleave** (from manifest dates `>= 2026-12-28`): even count since that date → general concept; odd → CS/software. Random choice **within** the due group. If the due group has no unpublished terms, pick from the other group.
- Eligible: entries with `"published": false` that are not in `manifest.json`.
- Variety (within the due group): terms in the category of the most recent `manifest.json` entry (latest `date`) are left out, unless that would leave nothing.
- After the page ships, set `"published": true` on that slug (step 5) and append it to `manifest.json` (step 4), so the next pick won't choose it.
- For **CS/software** picks only: if a term fails the bar below, remove it from the backlog and pick again rather than building it. **Never** remove slugs listed in `general-concept-slugs.json` for failing the CS bar.

**The bar (Patrick): every new CS/software backlog term must pass all three tests.**

> "Coyote time is a perfect one. You probably haven't heard of that term before, you've definitely experienced it before, and you probably have examples of it in your codebase. The idea is to make readers more knowledgeable about conceptual things and maybe learn a thing or two they could later apply to coding decisions."

1. **Named concept:** a phenomenon, principle, law, tradeoff, failure mode, design pattern or idea.
2. **Experienced but not necessarily named:** a working engineer has likely run into it, but may not know its name, or knows the name but not the mechanism.
3. **Changes decisions:** understanding it changes how you design, code or decide.

**Remove** anything mechanical: specific tools, commands, protocols, standards, file formats, products, attack or vulnerability names, auth methods, compiler pass names, syscall/OS plumbing, process rituals or methodologies, and anything git-related. Also remove generic textbook definitions that everyone already knows by name, unless there's a non-obvious named phenomenon inside them. No duplicates. **If in doubt, cut.**

| Keep | Remove |
|------|--------|
| Coyote Time, Hitstop, Impact Frame, CAP Theorem | Git Rebase, Git Bisect, Trunk-Based Development (anything git) |
| Thundering Herd, Cache Stampede, Retry Storm, Metastable Failure | CORS, DNS, HTTP/2 (protocols) |
| Tail Latency Amplification, Backpressure, Head-of-Line Blocking | bcrypt, Multi-Factor Auth (auth methods), Cross-Site Scripting (attack name) |
| Priority Inversion, Little's Law, Amdahl's Law | Dead Code Elimination (compiler pass), System Call (OS plumbing), Type Inference |
| Hyrum's Law, Conway's Law, Goodhart's Law, Chesterton's Fence | Pair Programming (process ritual) |
| Leaky Abstraction, Second-System Effect, Bikeshedding | Binary Search, Big-O, Microservices, MVC, Load Balancer (textbook definitions) |
| Idempotency, Eventual Consistency, Bloom Filter | Consistent Hashing (Algorithm) (duplicate of Consistent Hashing) |

**Grow the CS backlog:** after each daily page (general or CS/software), append **two** new CS/software terms to the end of `terms.json` — only ones that pass all three tests above. Use legacy `field` and a CS `category` from the list (not `general-concepts`). Do not add new general concepts beyond the 28 in `general-concept-slugs.json`. Each new entry needs `slug`, `term`, `field`, `category`, `difficulty`, `hook` and `"published": false`. No duplicate slugs or terms. If you cut a term later, add its slug to `PRUNED_SLUGS` in `scripts/generate-terms-json.mjs`. Don't reorder or edit existing entries; never touch published ones.

### General-concept pages

Pages for slugs in `general-concept-slugs.json` are **original explainers** for a general audience: plain language, everyday examples, and an interactive illustrated demo. Keep the same visual quality, accessibility, art pack, OG card, and demo-gate requirements as CS pages. Motion should still teach the mechanism, not decorate.

## Page quality bar

- Motion must **explain the mechanism** (not decoration). Prefer **Motion** (`motion/react`) or **GSAP**; SVG/canvas OK.
- Smooth easing, crisp typography, mobile-first layout.
- `prefers-reduced-motion`: static or simplified demo, no disorientation.
- Keyboard/touch accessible controls; labels on inputs.
- **No runtime network calls**; bundle dependencies only.
- Keep pages fast on mobile; demo islands may exceed 150KB if the library earns it.

## Shell hooks

Term pages use `TermLayout.astro` (sticky header, prev/next, archive, share, seen in `localStorage` key `daily-term:seen`). No extra shell edits per term.

### End-of-page CTA (automatic)

`TermLayout` appends `TermCta` after your content. Every published page gets a copyable **agent prompt**:

- **CS/software** (`general-concept-slugs.json` does not include the slug): codebase audits only — default from `defaultAgentPrompt()` (“Audit this codebase for …”). Override with `agentPrompt` on `TermLayout` when needed.
- **General concepts** (slug in `general-concept-slugs.json`): default from `defaultApplyAgentPrompt()` — the reader pastes a real decision, argument, or draft; the agent applies the concept with specific feedback and must **not** re-explain the page. Override with `agentPrompt` when a codebase audit genuinely fits (e.g. a narrow engineering angle).
- Link to [https://x.com/pnewell4](https://x.com/pnewell4)
- **Share on X** intent URL with term, page URL, and @pnewell4 (`encodeURIComponent`)

Optional override in `src/terms/<slug>.astro`:

```astro
<TermLayout entry={entry} prev={prev} next={next} agentPrompt="Your custom Cursor/agent prompt here…">
```

Theme the CTA with page tokens on `body.theme-*`: `--dt-cta-accent`, `--dt-cta-border`, `--dt-cta-accent-dim`. Keep it subtle — no banner styling.

### Page feedback link (automatic)

`TermLayout` also renders `TermFeedback` below the CTA on every published term page:

- **Suggest a fix** opens a new tab to the `feedback.yml` GitHub issue form with `title=[<slug>] `, plus URL-encoded `term`, live `page` (`https://pmn4.github.io/daily-term/t/<slug>/`), and manifest `date`.
- Issue bodies should lead with the live **page URL** when filing manually or from merge commits.
- Requires the repo `feedback` label (create in GitHub if missing).

## Commands

```bash
npm ci
npm run check          # manifest, terms rules, sections, public og dimensions
npm run build          # output to dist/
npm run capture:og     # Playwright ?og=1 → dist/t/<slug>/og.png (1200×630)
REQUIRE_DIST_OG=1 npm run check   # after capture:og — verifies dist og.png
npm run check:visual   # Playwright layout gates, then the demo gate (spawns previews)
npm run check:demos     # Demo gate alone (also chained into check:visual)
npm run preview        # local preview with base /daily-term/
npm run terms:generate # legacy generator; keeps terms.json order and fields, never resurrects PRUNED_SLUGS
npm run pick-term      # interleaved pick; use -- --seed <publish-date>
npm run test:pick-term # unit tests for pick / interleave behavior
node scripts/generate-og.mjs <slug>   # static fallback from og-hero art
```

## GitHub Pages

`.github/workflows/pages.yml` runs on **push to `main` and on pull requests**: `npm ci`, `npm run check`, `npm run test:pick-term`, `npm run build`, `npx playwright install chromium`, `npm run capture:og`, `REQUIRE_DIST_OG=1 npm run check`, `npm run check:visual` (which also runs the demo gate, `npm run check:demos`). PRs upload `og-pngs` artifacts. On push to `main` only: `upload-pages-artifact` (includes captured `og.png`) and `deploy-pages`. `og:image` uses `?v=<short sha>` from `GITHUB_SHA` at build time.