#!/usr/bin/env node
/**
 * Demo gate (`npm run check:demos`): data-driven, per-demo layout + interaction checks.
 *
 * Every published term must have `scripts/demo-gate/hooks/<slug>.mjs` (or be grandfathered in
 * legacy.json, which only warns). For each hooked demo the runner drives the page through the hook's
 * `run(ctx)` scenario at widths 320/360/375/390/1440 x DPR 1 and DPR 3 (DPR 3 = touch emulation) and
 * watches every animation frame for:
 *   (a) status/HUD/counter elements (`#dt-demo [aria-live]`, `[data-dt-gate]`, hook `gated`) that are
 *       clipped (scrollHeight/Width > client), change height between states, or shift the canvas;
 *   (b) tap-driven state transitions through real pointer taps on drawn canvas controls
 *       (`ctx.tapHit(id)`, regions published in `data-dt-hits`) and DOM controls;
 *   (c) the hook's `invariant({status, data})` (status text must not disagree with, or run ahead of,
 *       the stage state published in the canvas `data-dt-*` attributes for >200ms), plus
 *       `ctx.expectStatusClause` (e.g. a settled run with a loss must name the loss).
 * Starts `astro preview` on 127.0.0.1:4322 unless SKIP_PREVIEW=1 (PREVIEW_URL / PREVIEW_PORT override).
 * Env: DEMO_GATE_SLUGS=a,b to limit; DEMO_GATE_CONCURRENCY (default 4).
 */
import { chromium } from "playwright";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { assertPortFree, startPreview, waitForPreview } from "../lib/preview.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, "..", "..");
const HOOKS_DIR = process.env.DEMO_GATE_HOOKS_DIR ?? path.join(__dirname, "hooks");
const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, "manifest.json"), "utf8"));
const legacy = new Set(JSON.parse(fs.readFileSync(path.join(__dirname, "legacy.json"), "utf8")).slugs);

const HOST = process.env.PREVIEW_HOST ?? "127.0.0.1";
const PORT = Number(process.env.PREVIEW_PORT ?? "4322");
const BASE = process.env.PREVIEW_URL ?? `http://${HOST}:${PORT}/daily-term/`;
const MANAGE_PREVIEW = process.env.SKIP_PREVIEW !== "1";
const ONLY = process.env.DEMO_GATE_SLUGS?.split(",").filter(Boolean);
const CONCURRENCY = Number(process.env.DEMO_GATE_CONCURRENCY ?? "4");

const WIDTHS = [320, 360, 375, 390, 1440];
const DPRS = [1, 3];
/** Wall time scales ~linearly with published demos (10 width×DPR jobs each). */
const DEMO_GATE_BASE_MS = 90_000;
const DEMO_GATE_PER_DEMO_MS = 36_000;
const DEMO_GATE_HEADROOM = 1.55;
const BUDGET_MS = Math.ceil(
  (DEMO_GATE_BASE_MS + manifest.length * DEMO_GATE_PER_DEMO_MS) * DEMO_GATE_HEADROOM
);
console.log(
  `demo gate budget ${(BUDGET_MS / 1000).toFixed(0)}s (${manifest.length} demos, headroom ${DEMO_GATE_HEADROOM}x)`
);
const CONFIG_TIMEOUT_MS = 90_000;
const SHIFT_TOLERANCE_PX = 1.5;
const OVERFLOW_TOLERANCE_PX = 2;
const AUTO_GATED = "#dt-demo [aria-live], #dt-demo [data-dt-gate]";

const failures = [];
const warnings = [];
let previewProc = null;

const fail = (msg) => {
  failures.push(msg);
  console.error("FAIL:", msg);
};
const warn = (msg) => {
  warnings.push(msg);
  console.warn("WARN:", msg);
  if (process.env.GITHUB_ACTIONS) console.log(`::warning title=demo-gate::${msg}`);
};

const heightFor = (w) => (w <= 360 ? 568 : w <= 500 ? 844 : 900);

/** Runs inside the page: per-frame watcher for overflow, height stability and the hook invariant. */
function installWatcher({ selectors, invariantSrc }) {
  const invariant = invariantSrc ? (0, eval)(`(${invariantSrc})`) : null;
  const G = (window.__dtGate = { els: {}, canvas: null, overflow: [], inv: [], pending: {}, docOverflow: 0, frames: 0, stop: false });
  const keyOf = (el, i) => `${el.tagName.toLowerCase()}${el.id ? "#" + el.id : ""}${el.className && typeof el.className === "string" ? "." + el.className.trim().split(/\s+/).join(".") : ""}[${i}]`;
  const tick = (now) => {
    if (G.stop) return;
    G.frames += 1;
    const seen = new Set();
    const elements = [];
    for (const sel of selectors) {
      for (const el of document.querySelectorAll(sel)) {
        if (!seen.has(el)) {
          seen.add(el);
          elements.push(el);
        }
      }
    }
    const statuses = {};
    elements.forEach((el, i) => {
      const key = keyOf(el, i);
      const text = (el.textContent || "").trim();
      statuses[key] = text;
      const h = el.offsetHeight; // layout height: ignores transform animations
      if (h <= 0) return;
      const rec = (G.els[key] ??= { minH: h, maxH: h, minHText: text, maxHText: text });
      if (h < rec.minH) ((rec.minH = h), (rec.minHText = text));
      if (h > rec.maxH) ((rec.maxH = h), (rec.maxHText = text));
      if (el.scrollHeight > el.clientHeight + 2 || el.scrollWidth > el.clientWidth + 2) {
        if (G.overflow.length < 6 && !G.overflow.some((o) => o.key === key && o.text === text)) {
          G.overflow.push({ key, text, scrollH: el.scrollHeight, clientH: el.clientHeight, scrollW: el.scrollWidth, clientW: el.clientWidth });
        }
      }
    });
    const canvas = document.querySelector("#dt-demo canvas");
    if (canvas) {
      let top = 0;
      for (let n = canvas; n; n = n.offsetParent) top += n.offsetTop; // layout position: ignores transforms
      const h = canvas.offsetHeight;
      const c = (G.canvas ??= { minTop: top, maxTop: top, minH: h, maxH: h });
      c.minTop = Math.min(c.minTop, top);
      c.maxTop = Math.max(c.maxTop, top);
      c.minH = Math.min(c.minH, h);
      c.maxH = Math.max(c.maxH, h);
    }
    if (document.documentElement.scrollWidth > window.innerWidth + 2) G.docOverflow = document.documentElement.scrollWidth;
    if (invariant && canvas) {
      const keys = Object.keys(statuses);
      let msg = null;
      try {
        msg = invariant({ status: keys.length ? statuses[keys[0]] : "", statuses, data: { ...canvas.dataset } });
      } catch (e) {
        msg = `invariant threw: ${e}`;
      }
      if (msg) {
        G.pending[msg] ??= now;
        if (now - G.pending[msg] >= 200 && G.inv.length < 4 && !G.inv.some((v) => v.msg === msg)) {
          G.inv.push({ msg, status: keys.length ? statuses[keys[0]] : "", data: { ...canvas.dataset } });
        }
      }
      for (const m of Object.keys(G.pending)) if (m !== msg) delete G.pending[m];
    }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

class Ctx {
  constructor(page, cfg, slug, hook) {
    this.page = page;
    this.width = cfg.width;
    this.dpr = cfg.dpr;
    this.touch = cfg.touch;
    this.slug = slug;
    this.hook = hook;
    this.label = `${slug} @ ${cfg.width}px dpr${cfg.dpr}${cfg.touch ? " touch" : ""}`;
  }
  role(role, name) {
    return this.page.getByRole(role, { name });
  }
  /** Tap (touch ctx) or click a Locator / selector string. */
  async tap(target) {
    const loc = typeof target === "string" ? this.page.locator(target).first() : target;
    await loc.scrollIntoViewIfNeeded();
    if (this.touch) await loc.tap();
    else await loc.click();
  }
  async data() {
    return this.page.evaluate(() => ({ ...(document.querySelector("#dt-demo canvas")?.dataset ?? {}) }));
  }
  async statusText(selector) {
    const sel = selector ?? AUTO_GATED;
    return this.page.evaluate((s) => (document.querySelector(s)?.textContent ?? "").trim(), sel);
  }
  /** Wait until `pred(canvas.dataset)` is true (pred must be self-contained). */
  async waitData(pred, what, timeout = 12_000) {
    try {
      await this.page.waitForFunction(
        (src) => {
          const c = document.querySelector("#dt-demo canvas");
          return !!c && (0, eval)(`(${src})`)(c.dataset);
        },
        pred.toString(),
        { timeout }
      );
    } catch {
      throw new Error(`timed out waiting for ${what}; data=${JSON.stringify(await this.data())}`);
    }
  }
  /** Tap a drawn control published in `data-dt-hits` with a real pointer event at its centre. */
  async tapHit(id, settleMs = 350) {
    await this.waitData((d) => (d.dtHits || "").includes('"id":'), `drawn controls (data-dt-hits) before tapping '${id}'`, 8000);
    const hit = await this.page.evaluate(async (id) => {
      const c = document.querySelector("#dt-demo canvas");
      const hits = JSON.parse(c.dataset.dtHits || "[]");
      const h = hits.find((x) => x.id === id);
      if (!h) return { missing: hits.map((x) => x.id) };
      const r0 = c.getBoundingClientRect();
      window.scrollTo(0, Math.max(0, r0.top + window.scrollY + h.y + h.h / 2 - window.innerHeight / 2));
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      const r = c.getBoundingClientRect();
      return { x: r.left + h.x + h.w / 2, y: r.top + h.y + h.h / 2 };
    }, id);
    if (hit.missing) throw new Error(`no drawn control '${id}' (published: ${hit.missing.join(", ") || "none"})`);
    if (this.touch) await this.page.touchscreen.tap(hit.x, hit.y);
    else await this.page.mouse.click(hit.x, hit.y);
    await this.page.waitForTimeout(settleMs);
  }
  expect(cond, msg) {
    if (!cond) this.problem(msg);
  }
  problem(msg) {
    this.problems.push(`${this.label}: ${msg}`);
  }
  /**
   * Status text minus `strip` (the counters it already repeats) must still match `match`:
   * proves the status explains an event instead of echoing numbers.
   */
  async expectStatusClause({ selector, strip, match, what }) {
    const text = await this.statusText(selector);
    const rest = text.replace(strip, " ");
    if (!match.test(rest)) this.problem(`status must name ${what} but only says: "${text}"`);
  }
}

async function runConfig(browser, slug, hook, cfg) {
  const context = await browser.newContext({
    viewport: { width: cfg.width, height: heightFor(cfg.width) },
    deviceScaleFactor: cfg.dpr,
    hasTouch: cfg.touch,
    isMobile: cfg.touch && cfg.width <= 500,
  });
  context.setDefaultTimeout(20_000);
  const page = await context.newPage();
  const ctx = new Ctx(page, cfg, slug, hook);
  ctx.problems = [];
  const timer = setTimeout(() => ctx.problems.push(`${ctx.label}: config exceeded ${CONFIG_TIMEOUT_MS / 1000}s`), CONFIG_TIMEOUT_MS);
  try {
    await page.goto(new URL(`t/${slug}/`, BASE).href, { waitUntil: "domcontentloaded", timeout: 25_000 });
    await page.locator("#dt-demo").scrollIntoViewIfNeeded({ timeout: 18_000 });
    await page.waitForSelector("#dt-demo canvas", { state: "visible", timeout: 18_000 });
    if (hook?.ready) await hook.ready(ctx);
    const selectors = [AUTO_GATED, ...(hook?.gated ?? [])];
    await page.waitForTimeout(400);
    await page.evaluate(installWatcher, { selectors, invariantSrc: hook?.invariant?.toString() ?? null });
    const hasGated = await page.evaluate((sels) => sels.some((s) => document.querySelector(s)), selectors);
    if (!hasGated && hook) ctx.problem("no status element found: give the demo status `aria-live` text inside #dt-demo (or data-dt-gate)");
    if (hook?.run) {
      try {
        await hook.run(ctx);
      } catch (e) {
        ctx.problem(`scenario aborted: ${e.message}`);
      }
    } else {
      await page.waitForTimeout(900);
    }
    const g = await page.evaluate(() => {
      const G = window.__dtGate;
      G.stop = true;
      return G;
    });
    for (const o of g.overflow) {
      ctx.problem(`clipped: ${o.key} scroll ${o.scrollH}x${o.scrollW} > client ${o.clientH}x${o.clientW} ("${o.text.slice(0, 100)}")`);
    }
    for (const [key, r] of Object.entries(g.els)) {
      if (r.maxH - r.minH > SHIFT_TOLERANCE_PX) {
        ctx.problem(`layout shift: ${key} height ${r.minH.toFixed(1)} -> ${r.maxH.toFixed(1)}px between states ("${r.minHText.slice(0, 50)}" vs "${r.maxHText.slice(0, 50)}")`);
      }
    }
    if (!hook?.canvasMayShift && g.canvas && (g.canvas.maxTop - g.canvas.minTop > SHIFT_TOLERANCE_PX || g.canvas.maxH - g.canvas.minH > SHIFT_TOLERANCE_PX)) {
      ctx.problem(`layout shift: canvas moved/resized (top ${g.canvas.minTop.toFixed(1)}..${g.canvas.maxTop.toFixed(1)}, height ${g.canvas.minH.toFixed(1)}..${g.canvas.maxH.toFixed(1)})`);
    }
    if (g.docOverflow) ctx.problem(`horizontal page overflow (scrollWidth ${g.docOverflow} > ${cfg.width})`);
    for (const v of g.inv) ctx.problem(`status disagrees with stage: ${v.msg} | status="${v.status}"`);
    if (!g.frames) ctx.problem("watcher saw no frames");
  } catch (e) {
    ctx.problem(`setup failed: ${e.message.split("\n")[0]}`);
  } finally {
    clearTimeout(timer);
    await context.close().catch(() => {});
  }
  return ctx.problems;
}

async function pool(items, n, fn) {
  const queue = [...items];
  await Promise.all(
    Array.from({ length: n }, async () => {
      while (queue.length) await fn(queue.shift());
    })
  );
}

async function main() {
  const jobs = [];
  for (const entry of manifest) {
    if (ONLY && !ONLY.includes(entry.slug)) continue;
    const hookPath = path.join(HOOKS_DIR, `${entry.slug}.mjs`);
    let hook = null;
    if (fs.existsSync(hookPath)) {
      hook = (await import(pathToFileURL(hookPath).href)).default;
    } else if (legacy.has(entry.slug)) {
      warn(`demo '${entry.slug}' has no scripts/demo-gate/hooks/${entry.slug}.mjs (legacy): only generic overflow checks ran, taps and status-vs-stage are NOT covered`);
    } else {
      fail(`demo '${entry.slug}' is published but not opted in: add scripts/demo-gate/hooks/${entry.slug}.mjs (see AGENTS.md "Demo gate")`);
      continue;
    }
    if (hook?.canvasMayShift) warn(`demo '${entry.slug}' is exempt from the canvas layout-shift check: ${hook.canvasMayShift}`);
    for (const width of WIDTHS) for (const dpr of DPRS) jobs.push({ slug: entry.slug, hook, cfg: { width, dpr, touch: dpr === 3 } });
  }

  if (MANAGE_PREVIEW) {
    await assertPortFree(HOST, PORT);
    previewProc = startPreview(ROOT, HOST, PORT);
    await waitForPreview(BASE, previewProc, 45_000);
    console.log("Preview ready:", BASE);
  }
  const browser = await chromium.launch({ timeout: 20_000 });
  const ran = new Set();
  await pool(jobs, CONCURRENCY, async (job) => {
    ran.add(job.slug);
    const problems = await runConfig(browser, job.slug, job.hook, job.cfg);
    for (const p of problems) fail(p);
    if (!problems.length) console.log(`ok   ${job.slug} @ ${job.cfg.width}px dpr${job.cfg.dpr}`);
  });
  await browser.close().catch(() => {});
  console.log(`\nDemo gate: ${ran.size} demo(s), ${jobs.length} run(s), ${warnings.length} warning(s), ${failures.length} failure(s).`);
}

const budget = setTimeout(() => {
  console.error(`FAIL: demo gate exceeded ${BUDGET_MS / 1000}s`);
  previewProc?.kill("SIGKILL");
  process.exit(1);
}, BUDGET_MS);
budget.unref?.();

main()
  .catch((err) => {
    console.error(err);
    failures.push(String(err));
  })
  .finally(() => {
    previewProc?.kill("SIGTERM");
    process.exit(failures.length ? 1 : 0);
  });
