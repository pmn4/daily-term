#!/usr/bin/env node
/**
 * Playwright visual/layout regression gate for published term pages.
 * Starts `astro preview` on 127.0.0.1:4321 unless SKIP_PREVIEW=1.
 */
import { chromium } from "playwright";
import { spawn } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { assertOgCardPage } from "./og-card-assert.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, "..");
const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, "manifest.json"), "utf8"));

const PREVIEW_HOST = process.env.PREVIEW_HOST ?? "127.0.0.1";
const PREVIEW_PORT = Number(process.env.PREVIEW_PORT ?? "4321");
const PREVIEW_BASE = process.env.PREVIEW_URL ?? `http://${PREVIEW_HOST}:${PREVIEW_PORT}/daily-term/`;
const MANAGE_PREVIEW = process.env.SKIP_PREVIEW !== "1";

/** CI wall time scales ~linearly with manifest size; keep ≥40% headroom (see pages.yml). */
const VISUAL_BUDGET_BASE_MS = 52_000;
const VISUAL_BUDGET_PER_PAGE_MS = 22_000;
const VISUAL_BUDGET_HEADROOM = 1.4;
const SCRIPT_BUDGET_MS = Math.ceil(
  (VISUAL_BUDGET_BASE_MS + manifest.length * VISUAL_BUDGET_PER_PAGE_MS) * VISUAL_BUDGET_HEADROOM
);
const VISUAL_PAGE_WORKERS = Math.min(4, Math.max(1, Number(process.env.VISUAL_PAGE_WORKERS ?? "4")));

const PREVIEW_READY_MS = 45_000;
const PAGE_TIMEOUT_MS = 25_000;
const CANVAS_TIMEOUT_MS = 18_000;
const BROWSER_TIMEOUT_MS = 20_000;

const MOBILE_WIDTHS = [360, 390, 430];
const DESKTOP_WIDTHS = [1280, 1440, 1920];
/** Shell meta + seen dot must stay on one nowrap chunk; sweep tight widths where orphan dot used to appear. */
const SHELL_META_WIDTHS = (() => {
  const widths = [];
  for (let w = 320; w <= 820; w += 4) widths.push(w);
  widths.push(1440);
  return widths;
})();
const CHAR_CHECK_WIDTHS = [390, 1440];
const CHAR_HEIGHT_MIN = 0.12;
const CHAR_HEIGHT_MAX = 0.75;
const COYOTE_IDLE_HEIGHT_MAX = 0.48;
const SPARK_AREA_MAX = 0.35;
const SPARK_IDLE_MAX = 0.05;
const SPARK_FIST_TOLERANCE_FRAC = 0.06;
const SERIF_RE = /\bserif\b|times new roman|times\b/i;

const errors = [];
let previewProc = null;
let cleanedUp = false;

function fail(msg) {
  errors.push(msg);
  console.error("FAIL:", msg);
}

function assertPortFree(host, port) {
  return new Promise((resolve, reject) => {
    const probe = net.createServer();
    probe.once("error", (err) => {
      if (/** @type {NodeJS.ErrnoException} */ (err).code === "EADDRINUSE") {
        reject(new Error(`Port ${port} on ${host} is already in use — stop the other preview first`));
        return;
      }
      reject(err);
    });
    probe.listen(port, host, () => probe.close(() => resolve()));
  });
}

function startPreview() {
  const astroJs = path.join(ROOT, "node_modules", "astro", "astro.js");
  const child = spawn(
    process.execPath,
    [astroJs, "preview", "--host", PREVIEW_HOST, "--port", String(PREVIEW_PORT), "--base", "/daily-term/"],
    {
      cwd: ROOT,
      stdio: ["ignore", "pipe", "pipe"],
      env: { ...process.env, FORCE_COLOR: "0", CI: "1" },
    }
  );
  const logTail = [];
  const push = (chunk) => {
    const s = String(chunk);
    logTail.push(s);
    if (logTail.length > 40) logTail.shift();
    if (/error|listen|EADDRINUSE/i.test(s)) process.stderr.write(s);
  };
  child.stdout?.on("data", push);
  child.stderr?.on("data", push);
  child.__logTail = logTail;
  return child;
}

async function waitForPreview(url, timeoutMs) {
  const base = url.replace(/\/$/, "");
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    try {
      const res = await fetch(base + "/", { signal: AbortSignal.timeout(3000) });
      if (res.ok || res.status === 304) return;
    } catch {
      /* retry */
    }
    await new Promise((r) => setTimeout(r, 350));
  }
  const tail = previewProc?.__logTail?.join("").slice(-1200) ?? "";
  throw new Error(`Preview did not become ready: ${url}\n${tail}`);
}

function killPreview() {
  if (!previewProc) return;
  const proc = previewProc;
  previewProc = null;
  proc.kill("SIGTERM");
  setTimeout(() => {
    try {
      proc.kill("SIGKILL");
    } catch {
      /* already gone */
    }
  }, 2000).unref?.();
}

function cleanup(exitCode = errors.length ? 1 : 0) {
  if (cleanedUp) return;
  cleanedUp = true;
  clearTimeout(budgetTimer);
  killPreview();
  process.exit(exitCode);
}

console.log(
  `check:visual budget ${(SCRIPT_BUDGET_MS / 1000).toFixed(0)}s (${manifest.length} pages, headroom ${VISUAL_BUDGET_HEADROOM}x)`
);
let budgetTimer = setTimeout(() => {
  fail(`check:visual exceeded ${SCRIPT_BUDGET_MS / 1000}s budget`);
  cleanup(1);
}, SCRIPT_BUDGET_MS);
budgetTimer.unref?.();

/** Run async jobs with a fixed worker count (shared BrowserContext, one Page per job). */
async function runPool(workers, jobs) {
  if (!jobs.length) return;
  let next = 0;
  async function worker() {
    for (;;) {
      const i = next++;
      if (i >= jobs.length) return;
      await jobs[i]();
    }
  }
  await Promise.all(Array.from({ length: Math.min(workers, jobs.length) }, () => worker()));
}

async function waitForDemoCanvas(page) {
  await page.locator("#dt-demo").scrollIntoViewIfNeeded({ timeout: CANVAS_TIMEOUT_MS });
  await page.waitForSelector("#dt-demo canvas", { timeout: CANVAS_TIMEOUT_MS, state: "visible" });
}

async function primeCoyoteIdle(page) {
  await waitForDemoCanvas(page);
  await page.waitForTimeout(1200);
  await page.keyboard.down("ArrowRight");
  await page.waitForTimeout(400);
  await page.keyboard.up("ArrowRight");
}

async function waitCoyoteJumpApex(page) {
  await page.locator("#dt-demo canvas").click({ position: { x: 80, y: 120 } });
  await page.keyboard.down("Space");
  await page.waitForTimeout(120);
  await page.keyboard.up("Space");
  await page.waitForFunction(
    () => {
      const canvas = document.querySelector("#dt-demo canvas");
      if (!canvas) return false;
      return parseFloat(canvas.dataset.dtCoyoteAirY || "0") < -18;
    },
    { timeout: 6000 }
  );
  await page.waitForTimeout(90);
}

async function primeDemo(page, slug) {
  if (slug === "coyote-time") {
    await primeCoyoteIdle(page);
  } else if (slug === "hitstop") {
    await waitForDemoCanvas(page);
    await page.waitForTimeout(1200);
  } else if (slug === "impact-frame") {
    await waitForDemoCanvas(page);
    await page.waitForTimeout(1200);
    await page.getByRole("button", { name: /Play strike/i }).click({ timeout: 5000 }).catch(() => {});
    await page.waitForTimeout(1400);
  } else if (slug === "cap-theorem") {
    await waitForDemoCanvas(page);
    await page.waitForTimeout(1200);
  } else if (slug === "dark-pattern") {
    await waitForDemoCanvas(page);
    await page.waitForFunction(
      () => parseFloat(document.querySelector("#dt-demo canvas")?.dataset.dtCharHeightFrac || "0") > 0,
      { timeout: CANVAS_TIMEOUT_MS }
    );
  } else if (slug === "exactly-once") {
    await waitForDemoCanvas(page);
    await page.waitForFunction(
      () => document.querySelector("#dt-demo canvas")?.dataset.dtEoMode === "at-least-once",
      { timeout: CANVAS_TIMEOUT_MS }
    );
  } else if (slug === "phantom-read") {
    await waitForDemoCanvas(page);
    await page.waitForFunction(
      () => document.querySelector("#dt-demo canvas")?.dataset.dtPrStep === "idle",
      { timeout: CANVAS_TIMEOUT_MS }
    );
  } else if (slug === "fitts-law") {
    await waitForDemoCanvas(page);
    await page.waitForFunction(
      () => parseFloat(document.querySelector("#dt-demo canvas")?.dataset.dtCharHeightFrac || "0") > 0,
      { timeout: CANVAS_TIMEOUT_MS }
    );
  } else if (slug === "jakobs-law") {
    await waitForDemoCanvas(page);
    await page.waitForFunction(
      () =>
        document.querySelector("#dt-demo canvas")?.dataset.dtJlPhase === "idle" &&
        parseFloat(document.querySelector("#dt-demo canvas")?.dataset.dtCharHeightFrac || "0") > 0,
      { timeout: CANVAS_TIMEOUT_MS }
    );
  } else if (slug === "simpsons-paradox") {
    await waitForDemoCanvas(page);
    await page.waitForFunction(
      () => {
        const canvas = document.querySelector("#dt-demo canvas");
        if (!canvas) return false;
        return (
          canvas.dataset.dtSpView === "overall" &&
          parseFloat(canvas.dataset.dtCharHeightFrac || "0") > 0
        );
      },
      { timeout: CANVAS_TIMEOUT_MS }
    );
  } else if (slug === "postels-law") {
    await waitForDemoCanvas(page);
    await page.waitForFunction(
      () =>
        document.querySelector("#dt-demo canvas")?.dataset.dtPlPose === "idle" &&
        parseFloat(document.querySelector("#dt-demo canvas")?.dataset.dtCharHeightFrac || "0") > 0,
      { timeout: CANVAS_TIMEOUT_MS }
    );
  } else if (slug === "goodharts-law") {
    await waitForDemoCanvas(page);
    await page.waitForFunction(
      () => {
        const canvas = document.querySelector("#dt-demo canvas");
        if (!canvas) return false;
        return (
          canvas.dataset.dtGhMode === "outcomes" &&
          canvas.dataset.dtGhLayoutOk === "1" &&
          parseFloat(canvas.dataset.dtCharHeightFrac || "0") > 0
        );
      },
      { timeout: CANVAS_TIMEOUT_MS }
    );
  } else if (slug === "at-least-once") {
    await waitForDemoCanvas(page);
    await page.waitForFunction(
      () =>
        document.querySelector("#dt-demo canvas")?.dataset.dtAloHandler === "naive" &&
        parseFloat(document.querySelector("#dt-demo canvas")?.dataset.dtCharHeightFrac || "0") > 0,
      { timeout: CANVAS_TIMEOUT_MS }
    );
  } else if (slug === "lamport-clocks") {
    await waitForDemoCanvas(page);
    await page.waitForFunction(
      () =>
        document.querySelector("#dt-demo canvas")?.dataset.dtLcClockA === "0" &&
        parseFloat(document.querySelector("#dt-demo canvas")?.dataset.dtCharHeightFrac || "0") > 0,
      { timeout: CANVAS_TIMEOUT_MS }
    );
  } else if (slug === "yagni") {
    await waitForDemoCanvas(page);
    await page.waitForFunction(
      () =>
        document.querySelector("#dt-demo canvas")?.dataset.dtYgMode === "yagni" &&
        parseFloat(document.querySelector("#dt-demo canvas")?.dataset.dtCharHeightFrac || "0") > 0,
      { timeout: CANVAS_TIMEOUT_MS }
    );
  } else if (slug === "io-amplification") {
    await waitForDemoCanvas(page);
    await page.waitForFunction(
      () =>
        document.querySelector("#dt-demo canvas")?.dataset.dtIaPhase === "idle" &&
        document.querySelector("#dt-demo canvas")?.dataset.dtIaMode === "n-plus-one" &&
        parseFloat(document.querySelector("#dt-demo canvas")?.dataset.dtCharHeightFrac || "0") > 0,
      { timeout: CANVAS_TIMEOUT_MS }
    );
  } else if (slug === "psychology") {
    await waitForDemoCanvas(page);
    await page.waitForFunction(
      () =>
        document.querySelector("#dt-demo canvas")?.dataset.dtPsyLens === "attention" &&
        parseFloat(document.querySelector("#dt-demo canvas")?.dataset.dtCharHeightFrac || "0") > 0,
      { timeout: CANVAS_TIMEOUT_MS }
    );
  } else if (slug === "exposure-bias") {
    await waitForDemoCanvas(page);
    await page.waitForFunction(
      () =>
        document.querySelector("#dt-demo canvas")?.dataset.dtEbPhase === "idle" &&
        parseFloat(document.querySelector("#dt-demo canvas")?.dataset.dtCharHeightFrac || "0") > 0,
      { timeout: CANVAS_TIMEOUT_MS }
    );
  } else if (slug === "decision-theory") {
    await waitForDemoCanvas(page);
    await page.waitForFunction(
      () =>
        document.querySelector("#dt-demo canvas")?.dataset.dtDtScenario === "picnic" &&
        parseFloat(document.querySelector("#dt-demo canvas")?.dataset.dtCharHeightFrac || "0") > 0,
      { timeout: CANVAS_TIMEOUT_MS }
    );
  } else if (slug === "leader-election") {
    await waitForDemoCanvas(page);
    await page.waitForFunction(
      () =>
        document.querySelector("#dt-demo canvas")?.dataset.dtLeTerm === "1" &&
        parseFloat(document.querySelector("#dt-demo canvas")?.dataset.dtCharHeightFrac || "0") > 0,
      { timeout: CANVAS_TIMEOUT_MS }
    );
  } else if (slug === "evolutionary-biology") {
    await waitForDemoCanvas(page);
    await page.waitForFunction(
      () =>
        document.querySelector("#dt-demo canvas")?.dataset.dtEvoHabitat === "seeds" &&
        parseFloat(document.querySelector("#dt-demo canvas")?.dataset.dtCharHeightFrac || "0") > 0,
      { timeout: CANVAS_TIMEOUT_MS }
    );
  } else if (slug === "doherty-threshold") {
    await waitForDemoCanvas(page);
    await page.waitForFunction(
      () =>
        document.querySelector("#dt-demo canvas")?.dataset.dtDtPhase === "idle" &&
        parseFloat(document.querySelector("#dt-demo canvas")?.dataset.dtCharHeightFrac || "0") > 0,
      { timeout: CANVAS_TIMEOUT_MS }
    );
  }
}

function readCanvasMetrics(page) {
  return page.evaluate(() => {
    const canvas = document.querySelector("#dt-demo canvas, .term-hero__stage canvas");
    if (!canvas) return null;
    const frac = parseFloat(canvas.dataset.dtCharHeightFrac || "0");
    const inBounds = canvas.dataset.dtStageCharInBounds === "1";
    const sparkOpacity = parseFloat(canvas.dataset.dtHitstopSparkOpacity || "0");
    const sparkAreaFrac = parseFloat(canvas.dataset.dtHitstopSparkAreaFrac || "0");
    const phase = parseFloat(canvas.dataset.dtHitstopPhase || "0");
    const fistX = parseFloat(canvas.dataset.dtHitstopFistX || "0");
    const fistY = parseFloat(canvas.dataset.dtHitstopFistY || "0");
    const sparkCx = parseFloat(canvas.dataset.dtHitstopSparkCx || "0");
    const sparkCy = parseFloat(canvas.dataset.dtHitstopSparkCy || "0");
    const sparkHalf = parseFloat(canvas.dataset.dtHitstopSparkHalf || "0");
    const laneW = parseFloat(canvas.dataset.dtHitstopLaneW || "0");
    const torso = {
      left: parseFloat(canvas.dataset.dtHitstopTorsoL || "0"),
      right: parseFloat(canvas.dataset.dtHitstopTorsoR || "0"),
      top: parseFloat(canvas.dataset.dtHitstopTorsoT || "0"),
      bottom: parseFloat(canvas.dataset.dtHitstopTorsoB || "0"),
    };
    return { frac, inBounds, sparkOpacity, sparkAreaFrac, phase, fistX, fistY, sparkCx, sparkCy, sparkHalf, laneW, torso };
  });
}

async function checkCoyoteIdleHeight(page, width, height) {
  const url = new URL("t/coyote-time/", PREVIEW_BASE).href;
  await page.setViewportSize({ width, height });
  await page.goto(url, { waitUntil: "domcontentloaded", timeout: PAGE_TIMEOUT_MS });
  await waitForDemoCanvas(page);
  await page.waitForTimeout(1400);

  const metrics = await readCanvasMetrics(page);
  if (!metrics?.frac) {
    fail(`coyote-time idle @ ${width}px: metrics missing`);
    return;
  }
  if (metrics.frac > COYOTE_IDLE_HEIGHT_MAX) {
    fail(
      `coyote-time idle @ ${width}px: character height ${(metrics.frac * 100).toFixed(1)}% of stage (max ${COYOTE_IDLE_HEIGHT_MAX * 100}%)`
    );
  }
}

async function checkDemoCharacter(page, slug, width, height) {
  const url = new URL(`t/${slug}/`, PREVIEW_BASE).href;
  await page.setViewportSize({ width, height });
  await page.goto(url, { waitUntil: "domcontentloaded", timeout: PAGE_TIMEOUT_MS });
  await primeDemo(page, slug);

  const metrics = await readCanvasMetrics(page);

  if (!metrics || !metrics.frac) {
    fail(`${slug} @ ${width}px: demo character metrics missing (art still loading?)`);
    return;
  }
  if (!metrics.inBounds) fail(`${slug} @ ${width}px: main character bbox outside stage`);
  if (metrics.frac < CHAR_HEIGHT_MIN || metrics.frac > CHAR_HEIGHT_MAX) {
    fail(
      `${slug} @ ${width}px: character height ${(metrics.frac * 100).toFixed(1)}% of stage (want ${CHAR_HEIGHT_MIN * 100}-${CHAR_HEIGHT_MAX * 100}%)`
    );
  }
}

async function checkCoyoteJumpApex(page, width, height) {
  const url = new URL("t/coyote-time/", PREVIEW_BASE).href;
  await page.setViewportSize({ width, height });
  await page.goto(url, { waitUntil: "domcontentloaded", timeout: PAGE_TIMEOUT_MS });
  await primeCoyoteIdle(page);
  await waitCoyoteJumpApex(page);

  const metrics = await readCanvasMetrics(page);
  if (!metrics?.frac) {
    fail(`coyote-time jump @ ${width}px: metrics missing`);
    return;
  }
  if (!metrics.inBounds) {
    fail(`coyote-time jump @ ${width}px: character bbox outside stage at jump apex`);
  }
  if (metrics.frac < CHAR_HEIGHT_MIN || metrics.frac > CHAR_HEIGHT_MAX) {
    fail(
      `coyote-time jump @ ${width}px: character height ${(metrics.frac * 100).toFixed(1)}% at apex`
    );
  }
}

async function waitHitstopPhase(page, min, max) {
  await page.waitForFunction(
    ({ min, max }) => {
      const canvas = document.querySelector("#dt-demo canvas");
      if (!canvas) return false;
      const p = parseFloat(canvas.dataset.dtHitstopPhase || "0");
      return p >= min && p <= max;
    },
    { min, max },
    { timeout: 12000 }
  );
  await page.waitForTimeout(100);
}

async function checkHitstopSpark(page, width, height) {
  const url = new URL("t/hitstop/", PREVIEW_BASE).href;
  await page.setViewportSize({ width, height });
  await page.goto(url, { waitUntil: "domcontentloaded", timeout: PAGE_TIMEOUT_MS });
  await waitForDemoCanvas(page);
  await page.waitForTimeout(900);

  await waitHitstopPhase(page, 0.12, 0.34);
  let metrics = await readCanvasMetrics(page);
  if (!metrics) {
    fail(`hitstop @ ${width}px: canvas metrics missing`);
    return;
  }
  if (metrics.sparkOpacity > SPARK_IDLE_MAX) {
    fail(
      `hitstop @ ${width}px: spark still visible between hits (opacity ${metrics.sparkOpacity.toFixed(3)} > ${SPARK_IDLE_MAX})`
    );
  }

  await waitHitstopPhase(page, 0.43, 0.5);
  metrics = await readCanvasMetrics(page);
  if (!metrics) {
    fail(`hitstop hit @ ${width}px: canvas metrics missing`);
    return;
  }
  if (metrics.sparkOpacity < 0.2) {
    fail(`hitstop @ ${width}px: spark too faint on hit frame (${metrics.sparkOpacity.toFixed(3)})`);
  }
  if (metrics.sparkAreaFrac > SPARK_AREA_MAX) {
    fail(
      `hitstop @ ${width}px: spark area ${(metrics.sparkAreaFrac * 100).toFixed(1)}% of lane (max ${SPARK_AREA_MAX * 100}%)`
    );
  }
  if (!metrics.laneW || !metrics.sparkHalf) {
    fail(`hitstop @ ${width}px: spark placement metrics missing on hit frame`);
    return;
  }
  const dx = Math.abs(metrics.sparkCx - metrics.fistX);
  if (dx > metrics.laneW * SPARK_FIST_TOLERANCE_FRAC) {
    fail(
      `hitstop @ ${width}px: spark center ${dx.toFixed(1)}px from fist (max ${(metrics.laneW * SPARK_FIST_TOLERANCE_FRAC).toFixed(1)}px)`
    );
  }
  const sparkBox = {
    left: metrics.sparkCx - metrics.sparkHalf,
    right: metrics.sparkCx + metrics.sparkHalf,
    top: metrics.sparkCy - metrics.sparkHalf,
    bottom: metrics.sparkCy + metrics.sparkHalf,
  };
  const torso = metrics.torso;
  const overlapsTorso =
    sparkBox.left < torso.right &&
    sparkBox.right > torso.left &&
    sparkBox.top < torso.bottom &&
    sparkBox.bottom > torso.top;
  const centerInTorso =
    metrics.sparkCx >= torso.left &&
    metrics.sparkCx <= torso.right &&
    metrics.sparkCy >= torso.top &&
    metrics.sparkCy <= torso.bottom;
  if (torso.right > torso.left && !overlapsTorso && !centerInTorso) {
    fail(`hitstop @ ${width}px: spark bbox does not overlap defender torso on hit frame`);
  }
}

const IMPACT_FRAMES = 24;
const IMPACT_FRAME_MIN_DIFF = 1.15;

async function impactStageFingerprint(page) {
  return page.evaluate(() => {
    const c = document.querySelector("#dt-demo .imp-stage, .imp-stage");
    if (!c) return null;
    const ctx = c.getContext("2d");
    if (!ctx) return null;
    const w = c.width;
    const h = c.height;
    const step = 5;
    const out = [];
    for (let y = 0; y < h; y += step) {
      for (let x = 0; x < w; x += step) {
        const d = ctx.getImageData(x, y, 1, 1).data;
        out.push(d[0], d[1], d[2]);
      }
    }
    return out;
  });
}

function meanAbsDiff(a, b) {
  if (!a || !b || a.length !== b.length) return 0;
  let sum = 0;
  for (let i = 0; i < a.length; i++) sum += Math.abs(a[i] - b[i]);
  return sum / a.length;
}

async function checkImpactFrameMotion(page) {
  const url = new URL("t/impact-frame/", PREVIEW_BASE).href;
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(url, { waitUntil: "domcontentloaded", timeout: PAGE_TIMEOUT_MS });
  await waitForDemoCanvas(page);
  await page.waitForTimeout(1000);

  let prevFp = null;
  for (let i = 0; i < IMPACT_FRAMES; i++) {
    if (i > 0) await page.getByRole("button", { name: /Next frame/i }).click();
    await page.waitForTimeout(60);
    const fp = await impactStageFingerprint(page);
    if (!fp) {
      fail(`impact-frame @ 390: stage fingerprint missing at frame ${i}`);
      return;
    }
    if (prevFp) {
      const diff = meanAbsDiff(prevFp, fp);
      if (diff < IMPACT_FRAME_MIN_DIFF) {
        fail(`impact-frame @ 390: frames ${i - 1}→${i} look static (mean diff ${diff.toFixed(2)} < ${IMPACT_FRAME_MIN_DIFF})`);
      }
    }
    prevFp = fp;
  }
}

async function checkCapTheoremInteractions(page, width, height) {
  const url = new URL("t/cap-theorem/", PREVIEW_BASE).href;
  await page.setViewportSize({ width, height });
  await page.goto(url, { waitUntil: "domcontentloaded", timeout: PAGE_TIMEOUT_MS });
  await waitForDemoCanvas(page);
  await page.waitForFunction(
    () => document.querySelector("#dt-demo canvas")?.dataset.dtCapNodeA === "berry",
    { timeout: CANVAS_TIMEOUT_MS }
  );

  const writeBtn = page.getByRole("button", { name: /Write update/i });
  const resetBtn = page.getByRole("button", { name: /Reset replicas/i });
  try {
    await writeBtn.waitFor({ state: "visible", timeout: 8000 });
    await resetBtn.waitFor({ state: "visible", timeout: 3000 });
  } catch {
    fail(`cap-theorem @ ${width}px: Write/Reset buttons not visible (React component name bug?)`);
    return;
  }

  const hudOverlap = await page.evaluate(
    () => document.querySelector("#dt-demo canvas")?.dataset.dtCapHudOverlap ?? ""
  );
  if (hudOverlap === "1") {
    fail(`cap-theorem @ ${width}px: on-canvas status HUD overlaps replica feet`);
  }

  await writeBtn.click();
  await page.waitForFunction(
    () => {
      const c = document.querySelector("#dt-demo canvas");
      return c?.dataset.dtCapNodeA === "citrus" && c?.dataset.dtCapNodeB === "citrus";
    },
    { timeout: 8000 }
  );
  let status = await page.locator(".cap-status").innerText();
  if (!/citrus|replicated/i.test(status)) {
    fail(`cap-theorem @ ${width}px: no-partition write did not update status (${status})`);
  }

  await resetBtn.click();
  await page.waitForFunction(
    () => document.querySelector("#dt-demo canvas")?.dataset.dtCapNodeA === "berry",
    { timeout: 8000 }
  );

  await page.locator("label.dt-toggle").filter({ hasText: "Network partition" }).click();
  await page.waitForTimeout(350);
  const poseBeforeCpWrite = await page.evaluate(
    () => document.querySelector("#dt-demo canvas")?.dataset.dtCapPose ?? ""
  );
  if (poseBeforeCpWrite === "idle") {
    fail(`cap-theorem @ ${width}px: idle/checkmark pose must not show while partitioned (got ${poseBeforeCpWrite})`);
  }
  await writeBtn.click();
  await page.waitForFunction(
    () => {
      const c = document.querySelector("#dt-demo canvas");
      return c?.dataset.dtCapNodeA === "berry" && c?.dataset.dtCapNodeB === "berry";
    },
    { timeout: 8000 }
  );
  status = await page.locator(".cap-status").innerText();
  if (!/blocked|CP/i.test(status)) {
    fail(`cap-theorem @ ${width}px: CP write should stay on berry (${status})`);
  }

  await resetBtn.click();
  await page.locator("label.dt-toggle").filter({ hasText: "Network partition" }).click();
  await page.waitForTimeout(300);
  await page.getByText("AP — accept writes", { exact: false }).click();
  await page.waitForTimeout(350);
  await writeBtn.click();
  await page.waitForFunction(
    () => {
      const c = document.querySelector("#dt-demo canvas");
      return c?.dataset.dtCapNodeA === "citrus" && c?.dataset.dtCapNodeB === "berry";
    },
    { timeout: 8000 }
  );
  status = await page.locator(".cap-status").innerText();
  if (!/disagree|AP/i.test(status)) {
    fail(`cap-theorem @ ${width}px: AP write should diverge (${status})`);
  }
  let diverged = await page.evaluate(
    () => document.querySelector("#dt-demo canvas")?.dataset.dtCapDiverged === "1"
  );
  let pose = await page.evaluate(() => document.querySelector("#dt-demo canvas")?.dataset.dtCapPose ?? "");
  if (!diverged || pose !== "split") {
    fail(`cap-theorem @ ${width}px: AP first write should show diverged split pose (diverged=${diverged}, pose=${pose})`);
  }
  const conflictOk = await page.evaluate(
    () => document.querySelector("#dt-demo canvas")?.dataset.dtCapConflictInBounds === "1"
  );
  if (!conflictOk) {
    fail(`cap-theorem @ ${width}px: conflict pills/triangle must fit inside canvas after AP write`);
  }

  await writeBtn.click();
  await page.waitForFunction(
    () => {
      const c = document.querySelector("#dt-demo canvas");
      return c?.dataset.dtCapVerA === "3" && c?.dataset.dtCapVerB === "1";
    },
    { timeout: 8000 }
  );
  diverged = await page.evaluate(
    () => document.querySelector("#dt-demo canvas")?.dataset.dtCapDiverged === "1"
  );
  pose = await page.evaluate(() => document.querySelector("#dt-demo canvas")?.dataset.dtCapPose ?? "");
  if (!diverged || pose !== "split") {
    fail(
      `cap-theorem @ ${width}px: AP second write must stay diverged with split pose (diverged=${diverged}, pose=${pose})`
    );
  }
  const conflictOk2 = await page.evaluate(
    () => document.querySelector("#dt-demo canvas")?.dataset.dtCapConflictInBounds === "1"
  );
  if (!conflictOk2) {
    fail(`cap-theorem @ ${width}px: conflict chrome must stay inside canvas after second AP write`);
  }

  await resetBtn.click();
  await page.waitForFunction(
    () => document.querySelector("#dt-demo canvas")?.dataset.dtCapNodeA === "berry",
    { timeout: 8000 }
  );

  await page.goto(url, { waitUntil: "domcontentloaded", timeout: PAGE_TIMEOUT_MS });
  await waitForDemoCanvas(page);
  await page.waitForFunction(
    () => document.querySelector("#dt-demo canvas")?.dataset.dtCapNodeA === "berry",
    { timeout: CANVAS_TIMEOUT_MS }
  );
  await writeBtn.click();
  await page.locator("label.dt-toggle").filter({ hasText: "Network partition" }).click();
  await page.waitForTimeout(350);
  await writeBtn.click();
  await page.getByText("AP — accept writes", { exact: false }).click();
  await page.waitForTimeout(300);
  await writeBtn.click();
  await resetBtn.click();
  await page.waitForFunction(
    () => {
      const c = document.querySelector("#dt-demo canvas");
      return (
        c?.dataset.dtCapPartition === "0" &&
        c?.dataset.dtCapPose === "idle" &&
        c?.dataset.dtCapVerA === "1" &&
        c?.dataset.dtCapVerB === "1" &&
        c?.dataset.dtCapDiverged === "0"
      );
    },
    { timeout: 8000 }
  );
  const partitionOn = await page.locator('input[aria-label="Simulate network partition"]').isChecked();
  if (partitionOn) {
    fail(`cap-theorem @ ${width}px: Reset must turn partition off`);
  }
  status = await page.locator(".cap-status").innerText();
  if (!/Replicas agree|reads are consistent/i.test(status)) {
    fail(`cap-theorem @ ${width}px: Reset must restore full idle status (${status})`);
  }
}

async function checkDarkPatternInteractions(page, width, height) {
  const url = new URL("t/dark-pattern/", PREVIEW_BASE).href;
  await page.setViewportSize({ width, height });
  await page.goto(url, { waitUntil: "domcontentloaded", timeout: PAGE_TIMEOUT_MS });
  await waitForDemoCanvas(page);
  await page.waitForFunction(
    () => document.querySelector("#dt-demo canvas")?.dataset.dtDpPose === "calm",
    { timeout: CANVAS_TIMEOUT_MS }
  );

  const attemptBtn = page.getByRole("button", { name: /Attempt cancel/i });
  const resetBtn = page.getByRole("button", { name: /Reset flow/i });
  try {
    await attemptBtn.waitFor({ state: "visible", timeout: 8000 });
    await resetBtn.waitFor({ state: "visible", timeout: 3000 });
  } catch {
    fail(`dark-pattern @ ${width}px: Attempt/Reset buttons not visible`);
    return;
  }

  await attemptBtn.click();
  await page.waitForFunction(
    () => document.querySelector("#dt-demo canvas")?.dataset.dtDpStep === "1",
    { timeout: 8000 }
  );
  await attemptBtn.click();
  await page.waitForFunction(
    () => document.querySelector("#dt-demo canvas")?.dataset.dtDpCanceled === "1",
    { timeout: 8000 }
  );
  let status = await page.locator(".dp-status").innerText();
  if (!/Canceled cleanly/i.test(status)) {
    fail(`dark-pattern @ ${width}px: honest flow should cancel (${status})`);
  }

  await resetBtn.click();
  await page.waitForFunction(
    () => document.querySelector("#dt-demo canvas")?.dataset.dtDpStep === "0",
    { timeout: 8000 }
  );

  await page.getByRole("radio", { name: /Confirm shaming/i }).click();
  await page.waitForFunction(
    () => document.querySelector("#dt-demo canvas")?.dataset.dtDpPattern === "shame",
    { timeout: 8000 }
  );
  await page.getByRole("radio", { name: /Tap the loud primary CTA/i }).click();
  await attemptBtn.click();
  await attemptBtn.click();
  await page.waitForFunction(
    () => document.querySelector("#dt-demo canvas")?.dataset.dtDpTrapped === "1",
    { timeout: 8000 }
  );
  status = await page.locator(".dp-status").innerText();
  if (!/Trap sprung/i.test(status)) {
    fail(`dark-pattern @ ${width}px: shame + trap CTA should trap (${status})`);
  }

  await resetBtn.click();
  await page.getByRole("radio", { name: /Hunt for the real exit/i }).click();
  await attemptBtn.click();
  await attemptBtn.click();
  await page.waitForFunction(
    () => document.querySelector("#dt-demo canvas")?.dataset.dtDpCanceled === "1",
    { timeout: 8000 }
  );
  status = await page.locator(".dp-status").innerText();
  if (!/Canceled cleanly/i.test(status)) {
    fail(`dark-pattern @ ${width}px: shame exit path should cancel (${status})`);
  }

  await resetBtn.click();
  await page.getByRole("radio", { name: /Roach motel maze/i }).click();
  for (let i = 0; i < 4; i += 1) {
    await attemptBtn.click();
    await page.waitForTimeout(80);
  }
  const roachStep = await page.evaluate(() => document.querySelector("#dt-demo canvas")?.dataset.dtDpStep ?? "");
  if (parseInt(roachStep, 10) < 3) {
    fail(`dark-pattern @ ${width}px: roach flow should advance steps (step=${roachStep})`);
  }
}

async function assertEoStatusMatchesCounters(page, width, label = "") {
  const verdict = await page.evaluate(() => {
    const c = document.querySelector("#dt-demo canvas");
    if (!c) return "canvas missing";
    const status = document.querySelector(".eo-status")?.textContent?.trim() ?? "";
    const ledger = c.dataset.dtEoLedger ?? "0";
    const applied = c.dataset.dtEoApplied ?? "0";
    const lost = c.dataset.dtEoLost ?? "0";
    const dup = c.dataset.dtEoDupBlocked ?? "0";
    const inflight = c.dataset.dtEoInFlight ?? "0";
    const canvasStatus = c.dataset.dtEoStatus ?? "";
    if (status !== canvasStatus) return `dom vs canvas status (${status} vs ${canvasStatus})`;
    const dollars = (Number(ledger) / 100).toFixed(2);
    if (!status.includes(`$${dollars} on ledger`)) return `missing $${dollars}`;
    if (!status.includes(`Applied ${applied}`)) return `missing Applied ${applied}`;
    if (!status.includes(`Lost ${lost}`)) return `missing Lost ${lost}`;
    if (!status.includes(`Deduped ${dup}`)) return `missing Deduped ${dup}`;
    if (Number(inflight) > 0) {
      if (!status.includes(`${inflight} in flight`)) return `missing ${inflight} in flight`;
      if (status.includes("Last:")) return "last-event clause shown while packets in flight";
    } else if (/\d+ in flight/.test(status)) {
      return "stale in-flight count in status";
    }
    const sendSeq = Number(c.dataset.dtEoSendSeq ?? "0");
    if (sendSeq > 0 && Number(inflight) === 0 && !status.includes("Last: pay-")) {
      return "missing last-event clause after settle";
    }
    return null;
  });
  if (verdict) fail(`exactly-once status/counters @ ${width}px${label}: ${verdict}`);
}

async function assertEoStatusNotClipped(page, width, label) {
  const verdict = await page.evaluate(() => {
    const el = document.querySelector(".eo-status");
    if (!el) return "status element missing";
    if (el.scrollHeight > el.clientHeight + 2) {
      return `scroll ${el.scrollHeight} > client ${el.clientHeight}: ${(el.textContent || "").slice(0, 120)}`;
    }
    if (document.body.scrollWidth > window.innerWidth + 2) {
      return `horizontal overflow ${document.body.scrollWidth} > ${window.innerWidth}`;
    }
    return null;
  });
  if (verdict) fail(`exactly-once status clipped @ ${width}px (${label}): ${verdict}`);
}

async function checkExactlyOnceStatusOverflow(page, width, dpr = 1) {
  const url = new URL("t/exactly-once/", PREVIEW_BASE).href;
  const height = width <= 360 ? 568 : 844;
  await page.setViewportSize({ width, height });
  await page.goto(url, { waitUntil: "domcontentloaded", timeout: PAGE_TIMEOUT_MS });
  await waitForDemoCanvas(page);
  await page.waitForTimeout(1000);

  const publishBtn = page.getByRole("button", { name: /Publish payment event/i });
  const resetBtn = page.getByRole("button", { name: /Reset ledger/i });
  const modes = [
    ["at-most-once", /At-most-once/i],
    ["at-least-once", /At-least-once/i],
    ["exactly-once", /Exactly-once/i],
  ];

  for (const [modeLabel, radio] of modes) {
    await page.getByRole("radio", { name: radio }).click();
    await page.waitForFunction(
      () => document.querySelector("#dt-demo canvas")?.dataset.dtEoInFlight === "0",
      { timeout: CANVAS_TIMEOUT_MS }
    );
    await assertEoStatusNotClipped(page, width, `${modeLabel} idle dpr${dpr}`);

    await publishBtn.click();
    await page.waitForFunction(
      () => Number(document.querySelector("#dt-demo canvas")?.dataset.dtEoInFlight || "0") > 0,
      { timeout: 5000 }
    );
    await assertEoStatusNotClipped(page, width, `${modeLabel} in-flight dpr${dpr}`);

    for (let n = 1; n <= 3; n++) {
      await page.waitForFunction(
        () => document.querySelector("#dt-demo canvas")?.dataset.dtEoInFlight === "0",
        { timeout: 15000 }
      );
      await assertEoStatusNotClipped(page, width, `${modeLabel} publish-${n} settled dpr${dpr}`);
      if (n < 3) await publishBtn.click();
    }
  }

  await resetBtn.click();
  await page.waitForFunction(
    () => document.querySelector("#dt-demo canvas")?.dataset.dtEoLedger === "0",
    { timeout: 8000 }
  );
  await assertEoStatusNotClipped(page, width, `reset dpr${dpr}`);

  if (width === 390) {
    const h1Ok = await page.evaluate(() => {
      const h1 = document.querySelector("h1");
      if (!h1) return false;
      const r = h1.getBoundingClientRect();
      return r.top >= 0 && r.bottom <= window.innerHeight;
    });
    if (!h1Ok) fail(`exactly-once @ 390px: h1 not fully in first screen`);
  }
}

async function checkExactlyOnceNarrowLedger(page, width, dpr, height = 844) {
  const url = new URL("t/exactly-once/", PREVIEW_BASE).href;
  await page.setViewportSize({ width, height });
  await page.goto(url, { waitUntil: "domcontentloaded", timeout: PAGE_TIMEOUT_MS });
  await waitForDemoCanvas(page);
  await page.waitForFunction(
    () => document.querySelector("#dt-demo canvas")?.dataset.dtEoLedgerClear === "1",
    { timeout: CANVAS_TIMEOUT_MS }
  );
  const publishBtn = page.getByRole("button", { name: /Publish payment event/i });
  await publishBtn.click();
  await page.waitForFunction(
    () => Number(document.querySelector("#dt-demo canvas")?.dataset.dtEoInFlight || "0") > 0,
    { timeout: 5000 }
  );
  const clearMid = await page.evaluate(
    () => document.querySelector("#dt-demo canvas")?.dataset.dtEoLedgerClear === "1"
  );
  if (!clearMid) fail(`exactly-once ledger overlaps art @ ${width}px dpr${dpr} (in flight)`);
  await publishBtn.click();
  await page.waitForFunction(
    () => document.querySelector("#dt-demo canvas")?.dataset.dtEoInFlight === "0",
    { timeout: 12000 }
  );
  const clearDone = await page.evaluate(
    () => document.querySelector("#dt-demo canvas")?.dataset.dtEoLedgerClear === "1"
  );
  if (!clearDone) fail(`exactly-once ledger overlaps art @ ${width}px dpr${dpr} (after arrivals)`);
}

async function checkExactlyOnceInteractions(page, width, height) {
  const url = new URL("t/exactly-once/", PREVIEW_BASE).href;
  await page.setViewportSize({ width, height });
  await page.goto(url, { waitUntil: "domcontentloaded", timeout: PAGE_TIMEOUT_MS });
  await waitForDemoCanvas(page);
  await page.waitForFunction(
    () => document.querySelector("#dt-demo canvas")?.dataset.dtEoLedger === "0",
    { timeout: CANVAS_TIMEOUT_MS }
  );

  const publishBtn = page.getByRole("button", { name: /Publish payment event/i });
  const resetBtn = page.getByRole("button", { name: /Reset ledger/i });
  try {
    await publishBtn.waitFor({ state: "visible", timeout: 8000 });
    await resetBtn.waitFor({ state: "visible", timeout: 3000 });
  } catch {
    fail(`exactly-once @ ${width}px: Publish/Reset buttons not visible`);
    return;
  }

  await publishBtn.click();
  await page.waitForFunction(
    () => {
      const c = document.querySelector("#dt-demo canvas");
      return c?.dataset.dtEoLedger === "2000" && c?.dataset.dtEoInFlight === "0";
    },
    { timeout: 12000 }
  );
  await assertEoStatusMatchesCounters(page, width, " after at-least-once publish");
  const statusAfterAtLeast = await page.locator(".eo-status").innerText();
  if (
    !/\$20\.00 on ledger/.test(statusAfterAtLeast) ||
    !/Applied 2/.test(statusAfterAtLeast) ||
    !/Last: pay-1 retry duplicated the charge/.test(statusAfterAtLeast)
  ) {
    fail(`exactly-once @ ${width}px: at-least-once should double-apply (${statusAfterAtLeast})`);
  }

  await page.getByRole("radio", { name: /Exactly-once/i }).click();
  await page.waitForFunction(
    () => document.querySelector("#dt-demo canvas")?.dataset.dtEoLedger === "0",
    { timeout: 8000 }
  );
  await publishBtn.click();
  await page.waitForFunction(
    () => {
      const c = document.querySelector("#dt-demo canvas");
      return c?.dataset.dtEoLedger === "1000" && c?.dataset.dtEoInFlight === "0";
    },
    { timeout: 12000 }
  );
  await assertEoStatusMatchesCounters(page, width, " after exactly-once publish");
  const statusExact = await page.locator(".eo-status").innerText();
  if (
    !/\$10\.00 on ledger/.test(statusExact) ||
    !/Applied 1/.test(statusExact) ||
    !/Last: pay-1 applied once, retry deduped/.test(statusExact)
  ) {
    fail(`exactly-once @ ${width}px: exact mode should apply once (${statusExact})`);
  }

  await page.getByRole("radio", { name: /At-most-once/i }).click();
  await publishBtn.click();
  await publishBtn.click();
  await page.waitForFunction(
    () => {
      const c = document.querySelector("#dt-demo canvas");
      const status = document.querySelector(".eo-status")?.textContent ?? "";
      return (
        c?.dataset.dtEoLost === "1" &&
        c?.dataset.dtEoLedger === "1000" &&
        c?.dataset.dtEoInFlight === "0" &&
        status.includes("Last: pay-2 lost on wire")
      );
    },
    { timeout: 12000 }
  );
  await assertEoStatusMatchesCounters(page, width, " after at-most-once double publish");
  const statusAtMost = await page.locator(".eo-status").innerText();
  if (
    !/\$10\.00 on ledger/.test(statusAtMost) ||
    !/Lost 1/.test(statusAtMost) ||
    !/Last: pay-2 lost on wire/.test(statusAtMost)
  ) {
    fail(`exactly-once @ ${width}px: at-most-once should lose an event (${statusAtMost})`);
  }

  await resetBtn.click();
  await page.waitForFunction(
    () => document.querySelector("#dt-demo canvas")?.dataset.dtEoLedger === "0",
    { timeout: 8000 }
  );
}

async function getPhantomStepIndex(page) {
  return page.evaluate(() => {
    const order = ["idle", "a-open", "a-count-1", "b-insert", "a-count-2", "done"];
    const step = document.querySelector("#dt-demo canvas")?.dataset.dtPrStep ?? "idle";
    const i = order.indexOf(step);
    return i < 0 ? 0 : i;
  });
}

async function assertPhantomCountersMatchStage(page, width, label = "") {
  const verdict = await page.evaluate(() => {
    const c = document.querySelector("#dt-demo canvas");
    if (!c) return "canvas missing";
    const step = c.dataset.dtPrStep ?? "idle";
    const order = ["idle", "a-open", "a-count-1", "b-insert", "a-count-2", "done"];
    const idx = order.indexOf(step);
  const c1 = c.dataset.dtPrCount1 ?? "";
    const c2 = c.dataset.dtPrCount2 ?? "";
    if (idx < 2 && c1) return `COUNT1 set before a-count-1 (step=${step})`;
    if (idx < 4 && c2) return `COUNT2 set before a-count-2 (step=${step}, c2=${c2})`;
    return null;
  });
  if (verdict) fail(`phantom-read counters vs stage @ ${width}px${label}: ${verdict}`);
}

async function assertPhantomStatusNotClipped(page, width, label) {
  const verdict = await page.evaluate(() => {
    const el = document.querySelector(".pr-status");
    if (!el) return "status element missing";
    if (el.scrollHeight > el.clientHeight + 2) {
      return `scroll ${el.scrollHeight} > client ${el.clientHeight}: ${(el.textContent || "").slice(0, 120)}`;
    }
    if (document.body.scrollWidth > window.innerWidth + 2) {
      return `horizontal overflow ${document.body.scrollWidth} > ${window.innerWidth}`;
    }
    return null;
  });
  if (verdict) fail(`phantom-read status clipped @ ${width}px (${label}): ${verdict}`);
}

async function measurePhantomDemoLayout(page) {
  return page.evaluate(() => {
    const status = document.querySelector(".pr-status");
    const canvas = document.querySelector("#dt-demo canvas");
    return {
      statusH: status?.clientHeight ?? 0,
      statusScroll: status?.scrollHeight ?? 0,
      canvasTop: canvas?.getBoundingClientRect().top ?? 0,
      step: document.querySelector("#dt-demo canvas")?.dataset.dtPrStep ?? "",
    };
  });
}

async function checkPhantomReadStatusOverflow(page, width, dpr = 1) {
  const url = new URL("t/phantom-read/", PREVIEW_BASE).href;
  const height = width <= 360 ? 568 : 844;
  await page.setViewportSize({ width, height });
  await page.goto(url, { waitUntil: "domcontentloaded", timeout: PAGE_TIMEOUT_MS });
  await waitForDemoCanvas(page);
  await page.waitForTimeout(300);

  const levels = [
    ["READ COMMITTED", /READ COMMITTED/i],
    ["REPEATABLE READ", /REPEATABLE READ/i],
    ["SERIALIZABLE", /SERIALIZABLE/i],
  ];
  const stepBtn = page.getByRole("button", { name: /Step scenario/i });

  for (const [name, radio] of levels) {
    await page.getByRole("radio", { name: radio }).click();
    await page.waitForFunction(
      () => document.querySelector("#dt-demo canvas")?.dataset.dtPrStep === "idle",
      { timeout: 8000 }
    );
    await page.getByRole("button", { name: /Reset/i }).click();
    await page.waitForTimeout(80);
    const baseline = await measurePhantomDemoLayout(page);
    if (baseline.statusScroll > baseline.statusH + 2) {
      fail(
        `phantom-read status clipped @ ${width}px dpr${dpr} ${name} idle (scroll ${baseline.statusScroll} > ${baseline.statusH})`
      );
    }
    const baseStatusH = baseline.statusH;
    const baseCanvasTop = baseline.canvasTop;

    for (let i = 0; i < 5; i++) {
      await stepBtn.click();
      await page.waitForTimeout(60);
      const cur = await measurePhantomDemoLayout(page);
      if (cur.statusH !== baseStatusH) {
        fail(
          `phantom-read status height shifted @ ${width}px dpr${dpr} ${name} step=${cur.step} (${baseStatusH}px → ${cur.statusH}px)`
        );
      }
      if (Math.abs(cur.canvasTop - baseCanvasTop) > 1.5) {
        fail(
          `phantom-read canvas shifted @ ${width}px dpr${dpr} ${name} step=${cur.step} (top ${baseCanvasTop.toFixed(1)} → ${cur.canvasTop.toFixed(1)})`
        );
      }
      if (cur.statusScroll > cur.statusH + 2) {
        fail(
          `phantom-read status clipped @ ${width}px dpr${dpr} ${name} step=${cur.step} (scroll ${cur.statusScroll} > ${cur.statusH})`
        );
      }
    }
  }
}

async function checkPhantomReadInteractions(page, width, height) {
  const url = new URL("t/phantom-read/", PREVIEW_BASE).href;
  await page.setViewportSize({ width, height });
  await page.goto(url, { waitUntil: "domcontentloaded", timeout: PAGE_TIMEOUT_MS });
  await waitForDemoCanvas(page);
  await page.waitForFunction(
    () => document.querySelector("#dt-demo canvas")?.dataset.dtPrStep === "idle",
    { timeout: CANVAS_TIMEOUT_MS }
  );

  const runBtn = page.getByRole("button", { name: /Run full scenario/i });
  const stepBtn = page.getByRole("button", { name: /Step scenario/i });
  try {
    await runBtn.waitFor({ state: "visible", timeout: 8000 });
    await stepBtn.waitFor({ state: "visible", timeout: 3000 });
  } catch {
    fail(`phantom-read @ ${width}px: scenario buttons not visible`);
    return;
  }

  await runBtn.click();
  await page.waitForTimeout(1000);
  await runBtn.click();
  let lastIdx = await getPhantomStepIndex(page);
  for (let t = 0; t < 18; t++) {
    await page.waitForTimeout(150);
    const idx = await getPhantomStepIndex(page);
    if (idx < lastIdx) fail(`phantom-read @ ${width}px: double Run made step go backwards (${idx} < ${lastIdx})`);
    lastIdx = Math.max(lastIdx, idx);
    await assertPhantomCountersMatchStage(page, width, " (double Run)");
  }

  await page.getByRole("button", { name: /Reset/i }).click();
  await page.waitForFunction(
    () => document.querySelector("#dt-demo canvas")?.dataset.dtPrStep === "idle",
    { timeout: 8000 }
  );

  await runBtn.click();
  await page.waitForTimeout(4000);
  await page.getByRole("button", { name: /Reset/i }).click();
  await page.waitForFunction(
    () => document.querySelector("#dt-demo canvas")?.dataset.dtPrStep === "idle",
    { timeout: 8000 }
  );
  const afterReset = await page.evaluate(() => document.querySelector("#dt-demo canvas")?.dataset ?? {});
  if (afterReset.dtPrStep !== "idle" || afterReset.dtPrCount2) {
    fail(`phantom-read @ ${width}px: Reset mid-run should idle and clear COUNT2 (${JSON.stringify(afterReset)})`);
  }

  await runBtn.click();
  await page.waitForTimeout(1200);
  await page.getByRole("radio", { name: /SERIALIZABLE/i }).click();
  await page.waitForTimeout(400);
  await assertPhantomCountersMatchStage(page, width, " (isolation switch mid-run)");
  let mono = await getPhantomStepIndex(page);
  await page.waitForTimeout(2000);
  const monoAfter = await getPhantomStepIndex(page);
  if (monoAfter < mono) fail(`phantom-read @ ${width}px: step went backwards after isolation switch`);

  await page.getByRole("button", { name: /Reset/i }).click();
  await page.getByRole("radio", { name: /READ COMMITTED/i }).click();
  await page.waitForFunction(
    () => document.querySelector("#dt-demo canvas")?.dataset.dtPrStep === "idle",
    { timeout: 8000 }
  );

  for (let i = 0; i < 5; i++) {
    await stepBtn.click();
    await page.waitForTimeout(60);
  }
  await page.waitForFunction(
    () => document.querySelector("#dt-demo canvas")?.dataset.dtPrStep === "done",
    { timeout: 8000 }
  );
  await assertPhantomCountersMatchStage(page, width, " (RC stepped)");
  let ds = await page.evaluate(() => document.querySelector("#dt-demo canvas")?.dataset ?? {});
  if (ds.dtPrPhantom !== "1" || ds.dtPrCount1 !== "3" || ds.dtPrCount2 !== "4") {
    fail(
      `phantom-read @ ${width}px: READ COMMITTED should phantom (phantom=${ds.dtPrPhantom}, c1=${ds.dtPrCount1}, c2=${ds.dtPrCount2})`
    );
  }
  let status = await page.locator(".pr-status").innerText();
  if (!/phantom \(\+1\)|phantom 3/i.test(status)) {
    fail(`phantom-read @ ${width}px: status should mention phantom (${status})`);
  }

  await page.getByRole("radio", { name: /REPEATABLE READ/i }).click();
  await page.waitForFunction(
    () => document.querySelector("#dt-demo canvas")?.dataset.dtPrStep === "idle",
    { timeout: 8000 }
  );
  await page.getByRole("button", { name: /Reset/i }).click();
  for (let i = 0; i < 5; i++) {
    await stepBtn.click();
    await page.waitForTimeout(60);
  }
  await page.waitForFunction(
    () => document.querySelector("#dt-demo canvas")?.dataset.dtPrStep === "done",
    { timeout: 8000 }
  );
  ds = await page.evaluate(() => document.querySelector("#dt-demo canvas")?.dataset ?? {});
  if (ds.dtPrPhantom !== "1" || ds.dtPrCount2 !== "4" || ds.dtPrCount1 !== "3") {
    fail(
      `phantom-read @ ${width}px: ANSI REPEATABLE READ should still phantom in demo (c1=${ds.dtPrCount1}, c2=${ds.dtPrCount2}, phantom=${ds.dtPrPhantom})`
    );
  }

  await page.getByRole("radio", { name: /SERIALIZABLE/i }).click();
  await page.getByRole("button", { name: /Reset/i }).click();
  for (let i = 0; i < 5; i++) {
    await stepBtn.click();
    await page.waitForTimeout(60);
  }
  await page.waitForFunction(
    () => document.querySelector("#dt-demo canvas")?.dataset.dtPrStep === "done",
    { timeout: 8000 }
  );
  ds = await page.evaluate(() => document.querySelector("#dt-demo canvas")?.dataset ?? {});
  if (ds.dtPrBlocked !== "1" || ds.dtPrFilled !== "3") {
    fail(`phantom-read @ ${width}px: SERIALIZABLE should block insert (blocked=${ds.dtPrBlocked}, filled=${ds.dtPrFilled})`);
  }
  status = await page.locator(".pr-status").innerText();
  if (!/blocked|abort|prevented|serialization|SSI/i.test(status)) {
    fail(`phantom-read @ ${width}px: serializable status should mention block (${status})`);
  }
  await assertPhantomStatusNotClipped(page, width, "after interactions");
}

async function checkTermFeedbackLink(page, entry) {
  const link = page.locator("#dt-feedback-link");
  if ((await link.count()) === 0) {
    fail(`${entry.slug}: missing #dt-feedback-link`);
    return;
  }
  const term = await link.getAttribute("data-term");
  const pageUrl = await link.getAttribute("data-page");
  const expectedPage = `https://pmn4.github.io/daily-term/t/${entry.slug}/`;
  if (term !== entry.slug) {
    fail(`${entry.slug}: feedback data-term want ${entry.slug}, got ${term}`);
  }
  if (pageUrl !== expectedPage) {
    fail(`${entry.slug}: feedback data-page want ${expectedPage}, got ${pageUrl}`);
  }
  const href = (await link.getAttribute("href")) ?? "";
  if (!href.includes("template=feedback.yml") && !href.includes("template%3Dfeedback.yml")) {
    fail(`${entry.slug}: feedback href missing feedback.yml template`);
  }
  let termInHref = href.includes(entry.term);
  try {
    const termParam = new URL(href).searchParams.get("term");
    termInHref = termInHref || termParam === entry.term;
  } catch {
    const termEnc = encodeURIComponent(entry.term);
    const termPlus = entry.term.replace(/ /g, "+");
    termInHref = termInHref || href.includes(termEnc) || href.includes(termPlus);
  }
  if (!termInHref) {
    fail(`${entry.slug}: feedback href missing term query`);
  }
  if (!href.includes(encodeURIComponent(expectedPage)) && !href.includes(expectedPage)) {
    fail(`${entry.slug}: feedback href missing page query`);
  }
}

const H1_TOP_MAX_390 = 780;

async function checkImpactPlayStrike(page, width, height) {
  const url = new URL("t/impact-frame/", PREVIEW_BASE).href;
  await page.setViewportSize({ width, height });
  await page.goto(url, { waitUntil: "domcontentloaded", timeout: PAGE_TIMEOUT_MS });
  await waitForDemoCanvas(page);
  await page.waitForTimeout(800);
  await page.getByRole("button", { name: /Play strike/i }).click({ timeout: 5000 });
  await page.waitForFunction(
    () => document.querySelector(".imp-stage")?.dataset.dtImpactPlayDone === "1",
    { timeout: 15_000 }
  );
  await page.waitForTimeout(120);
  const state = await page.evaluate(() => {
    const c = document.querySelector(".imp-stage");
    const label = document.querySelector(".imp-frame-label")?.textContent?.trim() ?? "";
    return {
      frame: c?.dataset.dtImpactFrame ?? "",
      max: c?.dataset.dtImpactFrameMax ?? "",
      label,
    };
  });
  const last = String(IMPACT_FRAMES - 1);
  if (state.frame !== last || state.max !== last) {
    fail(`impact-frame @ ${width}px: play ended on frame ${state.frame}/${state.max} (want ${last}/${last})`);
  }
  const wantLabel = `Frame ${last} / ${last}`;
  if (state.label !== wantLabel) {
    fail(`impact-frame @ ${width}px: label "${state.label}" (want "${wantLabel}")`);
  }
}

function rectsOverlap(a, b) {
  return (
    a.left < b.right - 0.5 &&
    a.right > b.left + 0.5 &&
    a.top < b.bottom - 0.5 &&
    a.bottom > b.top + 0.5
  );
}

async function assertNavOneRow(page, slug, width, label = "") {
  const spread = await page.evaluate(() => {
    const nav = document.querySelector(".dt-shell__nav");
    if (!nav) return -1;
    const tops = [...nav.querySelectorAll("a, button")].map((el) => el.getBoundingClientRect().top);
    if (!tops.length) return -1;
    return Math.max(...tops) - Math.min(...tops);
  });
  if (spread < 0) {
    fail(`${slug} @ ${width}px${label}: .dt-shell__nav missing`);
    return;
  }
  if (spread > 6) {
    fail(`${slug} @ ${width}px${label}: nav must stay on one row (row spread ${spread.toFixed(1)}px)`);
  }
}

async function checkShellMetaLayout(page, slug) {
  const url = new URL(`t/${slug}/`, PREVIEW_BASE).href;
  await page.goto(url, { waitUntil: "domcontentloaded", timeout: PAGE_TIMEOUT_MS });
  await page.evaluate(() => {
    const dot = document.querySelector(".dt-seen-dot");
    if (dot) dot.setAttribute("data-seen", "true");
  });

  await page.setViewportSize({ width: 1440, height: 900 });
  const desktopInnerH = await page.evaluate(
    () => document.querySelector(".dt-shell__inner")?.getBoundingClientRect().height ?? 0
  );

  for (const width of SHELL_META_WIDTHS) {
    await page.setViewportSize({ width, height: width <= 500 ? 844 : 900 });
    const result = await page.evaluate(() => {
      const inner = document.querySelector(".dt-shell__inner");
      const meta = document.querySelector(".dt-shell__meta");
      const dot = document.querySelector(".dt-seen-dot");
      const date = document.querySelector(".dt-shell__meta-date");
      const wrap = document.querySelector(".dt-shell__meta-date-wrap");
      if (!inner || !meta || !wrap || !date || !dot) {
        return { ok: false, why: "missing shell meta nodes" };
      }
      if (!wrap.contains(dot)) return { ok: false, why: "seen dot outside date wrap" };
      const dotR = dot.getBoundingClientRect();
      const dateR = date.getBoundingClientRect();
      const wrapR = wrap.getBoundingClientRect();
      const mid = (r) => (r.top + r.bottom) / 2;
      if (Math.abs(mid(dotR) - mid(dateR)) > 4) {
        return { ok: false, why: `seen dot not vertically aligned with date` };
      }
      if (dotR.top < wrapR.top - 2 || dotR.bottom > wrapR.bottom + 2) {
        return { ok: false, why: "seen dot outside date wrap box" };
      }
      if (dotR.left < dateR.left - 1) {
        return { ok: false, why: "seen dot before date" };
      }
      const ir = inner.getBoundingClientRect();
      const mr = meta.getBoundingClientRect();
      if (mr.right > ir.right + 2) {
        return { ok: false, why: `meta overflows shell by ${(mr.right - ir.right).toFixed(1)}px` };
      }
      const doc = document.documentElement;
      if (doc.scrollWidth > window.innerWidth + 1) {
        return { ok: false, why: `horizontal scroll ${doc.scrollWidth}px > ${window.innerWidth}px` };
      }
      const parts = [...meta.querySelectorAll(":scope > .dt-shell__meta-part")];
      const rowTops = [...new Set(parts.map((p) => Math.round(p.getBoundingClientRect().top)))].sort(
        (a, b) => a - b
      );
      const wrapTop = Math.round(wrap.getBoundingClientRect().top);
      const dotTop = Math.round(dotR.top);
      const dotRowIdx = rowTops.indexOf(dotTop);
      const wrapRowIdx = rowTops.indexOf(wrapTop);
      if (dotRowIdx >= 0 && wrapRowIdx >= 0 && dotRowIdx !== wrapRowIdx) {
        return { ok: false, why: "seen dot on different meta row than date wrap" };
      }
      return { ok: true, innerH: ir.height };
    });
    if (!result.ok) {
      fail(`${slug} @ ${width}px: ${result.why}`);
      continue;
    }
    if (width === 1440 && Math.abs(result.innerH - desktopInnerH) > 1) {
      fail(`${slug} @ 1440px: shell inner height drifted (${result.innerH} vs baseline ${desktopInnerH})`);
    }
  }
}

async function checkNavSingleRow360(page, slug) {
  const url = new URL(`t/${slug}/`, PREVIEW_BASE).href;
  await page.setViewportSize({ width: 360, height: 844 });
  await page.goto(url, { waitUntil: "domcontentloaded", timeout: PAGE_TIMEOUT_MS });
  await waitForDemoCanvas(page).catch(() => {});
  await assertNavOneRow(page, slug, 360);
  await page.locator("#dt-share-btn").click();
  await page.waitForTimeout(250);
  await assertNavOneRow(page, slug, 360, " after Share");
}

async function checkShareMobileNoOverlap(page, slug) {
  const url = new URL(`t/${slug}/`, PREVIEW_BASE).href;
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(url, { waitUntil: "domcontentloaded", timeout: PAGE_TIMEOUT_MS });
  await waitForDemoCanvas(page).catch(() => {});

  await page.locator("#dt-share-btn").click();
  await page.waitForTimeout(200);

  const result = await page.evaluate(() => {
    const rectOf = (el) => {
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { top: r.top, left: r.left, right: r.right, bottom: r.bottom };
    };
    const overlaps = (a, b) =>
      a &&
      b &&
      a.left < b.right - 0.5 &&
      a.right > b.left + 0.5 &&
      a.top < b.bottom - 0.5 &&
      a.bottom > b.top + 0.5;

    const h1 = rectOf(document.querySelector(".term-hero__title"));
    const lede = rectOf(document.querySelector(".term-hero__copy .lede"));
    const nav = rectOf(document.querySelector(".dt-shell__nav"));
    const protectedRects = [h1, lede, nav].filter(Boolean);

    const visibleFixedOverlay = (el) => {
      const style = getComputedStyle(el);
      if (style.display === "none" || style.visibility === "hidden") return false;
      if (parseFloat(style.opacity) < 0.05) return false;
      if (style.position !== "fixed") return false;
      const r = el.getBoundingClientRect();
      return r.width > 1 && r.height > 1;
    };

    const offenders = [];
    const toast = document.getElementById("dt-toast");
    if (toast?.dataset.show === "true") offenders.push("#dt-toast[data-show=true]");

    for (const el of document.querySelectorAll("body *")) {
      if (!visibleFixedOverlay(el)) continue;
      const er = rectOf(el);
      for (const pr of protectedRects) {
        if (overlaps(er, pr)) {
          const id = el.id ? `#${el.id}` : el.className?.toString?.() || el.tagName;
          offenders.push(id);
          break;
        }
      }
    }

    const btn = document.getElementById("dt-share-btn");
    return {
      offenders: [...new Set(offenders)],
      btnLabel: btn?.textContent?.trim() ?? "",
      toastShow: toast?.dataset.show ?? "",
    };
  });

  if (result.toastShow === "true") {
    fail(`${slug} @ 390px: floating #dt-toast must not show on narrow viewports after Share`);
  }
  if (result.offenders.length) {
    fail(`${slug} @ 390px: Share overlays hero/nav (${result.offenders.join(", ")})`);
  }
  if (!/Copied ✓|Shared ✓/.test(result.btnLabel)) {
    fail(`${slug} @ 390px: Share button should confirm in-place (got "${result.btnLabel}")`);
  }
}

async function checkOgCardPage(page, slug) {
  const url = new URL(`t/${slug}/og-card/`, PREVIEW_BASE).href;
  await page.setViewportSize({ width: 1200, height: 630 });
  await page.goto(url, { waitUntil: "networkidle", timeout: PAGE_TIMEOUT_MS });
  await page.locator("#og-card-root[data-dt-og-ready='1']").waitFor({ state: "attached", timeout: CANVAS_TIMEOUT_MS });
  const verdict = await assertOgCardPage(page);
  if (!verdict.ok) {
    fail(`og-card ${slug} @ 1200x630: ${verdict.reason}`);
  }
}

async function checkTermH1Font(page, slug, width) {
  const url = new URL(`t/${slug}/`, PREVIEW_BASE).href;
  await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
  await page.goto(url, { waitUntil: "domcontentloaded", timeout: PAGE_TIMEOUT_MS });
  const family = await page.evaluate(() => {
    const h1 = document.querySelector(".term-hero__title");
    if (!h1) return "";
    return getComputedStyle(h1).fontFamily;
  });
  if (!family) {
    fail(`${slug} @ ${width}px: hero h1 missing`);
    return;
  }
  if (SERIF_RE.test(family) && !/system-ui|segoe|roboto|hiragino|helvetica|arial|sans-serif/i.test(family)) {
    fail(`${slug} @ ${width}px: hero h1 uses serif fallback (${family})`);
  }
}

async function checkPage(page, slug, width, height) {
  const url = new URL(`t/${slug}/`, PREVIEW_BASE).href;
  await page.setViewportSize({ width, height });
  await page.goto(url, { waitUntil: "domcontentloaded", timeout: PAGE_TIMEOUT_MS });
  await waitForDemoCanvas(page).catch(() => {});

  const layout = await page.evaluate(() => {
    const doc = document.documentElement;
    const horizontalOverflow = doc.scrollWidth > window.innerWidth + 1;
    const copy = document.querySelector(".term-hero__copy");
    const h1 = document.querySelector(".term-hero__title");
    let titleOverflow = false;
    if (copy && h1) {
      const cr = copy.getBoundingClientRect();
      const hr = h1.getBoundingClientRect();
      titleOverflow =
        hr.left < cr.left - 2 || hr.right > cr.right + 2 || hr.width > cr.width + 2;
    }
    const toast = document.getElementById("dt-toast");
    let toastPeek = false;
    if (toast && toast.getAttribute("data-show") !== "true") {
      const tr = toast.getBoundingClientRect();
      toastPeek = tr.top < window.innerHeight && tr.bottom > window.innerHeight - 2;
    }
    const h1Top = h1 ? h1.getBoundingClientRect().top : null;
    return {
      horizontalOverflow,
      titleOverflow,
      toastPeek,
      scrollWidth: doc.scrollWidth,
      innerWidth: window.innerWidth,
      h1Top,
    };
  });

  if (layout.horizontalOverflow) {
    fail(`${slug} @ ${width}px: horizontal scroll (scrollWidth ${layout.scrollWidth} > ${layout.innerWidth})`);
  }
  if (layout.titleOverflow) fail(`${slug} @ ${width}px: hero h1 overflows .term-hero__copy column`);
  if (layout.toastPeek) fail(`${slug} @ ${width}px: hidden #dt-toast visible in viewport`);
  if (width === 390 && height >= 844 && layout.h1Top != null && layout.h1Top > H1_TOP_MAX_390) {
    fail(`${slug} @ 390x844: h1 top ${layout.h1Top.toFixed(1)}px exceeds ${H1_TOP_MAX_390}px`);
  }
}

async function withPage(context, fn) {
  const page = await context.newPage();
  try {
    await fn(page);
  } finally {
    await page.close().catch(() => {});
  }
}

/** Every layout/assertion gate that runs once per manifest entry (all slugs). */
async function checkManifestEntry(context, entry) {
  for (const w of MOBILE_WIDTHS) {
    await withPage(context, (page) => checkPage(page, entry.slug, w, 844));
  }
  for (const w of DESKTOP_WIDTHS) {
    await withPage(context, (page) => checkPage(page, entry.slug, w, 900));
  }
  for (const w of CHAR_CHECK_WIDTHS) {
    await withPage(context, (page) => checkDemoCharacter(page, entry.slug, w, w === 390 ? 844 : 900));
  }
  for (const w of CHAR_CHECK_WIDTHS) {
    await withPage(context, (page) => checkTermH1Font(page, entry.slug, w));
  }
  await withPage(context, async (page) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(new URL(`t/${entry.slug}/`, PREVIEW_BASE).href, {
      waitUntil: "domcontentloaded",
      timeout: PAGE_TIMEOUT_MS,
    });
    await checkTermFeedbackLink(page, entry);
  });
  await withPage(context, (page) => checkShareMobileNoOverlap(page, entry.slug));
  await withPage(context, (page) => checkNavSingleRow360(page, entry.slug));
  await withPage(context, (page) => checkShellMetaLayout(page, entry.slug));
  await withPage(context, (page) => checkOgCardPage(page, entry.slug));
}

async function main() {
  const visualStarted = Date.now();

  if (MANAGE_PREVIEW) {
    await assertPortFree(PREVIEW_HOST, PREVIEW_PORT);
    previewProc = startPreview();
    await waitForPreview(PREVIEW_BASE, PREVIEW_READY_MS);
    console.log("Preview ready:", PREVIEW_BASE);
  }

  const browser = await chromium.launch({ timeout: BROWSER_TIMEOUT_MS });
  const context = await browser.newContext();
  await context.grantPermissions(["clipboard-read", "clipboard-write"], {
    origin: new URL(PREVIEW_BASE).origin,
  });
  context.setDefaultTimeout(PAGE_TIMEOUT_MS);

  const slugsChecked = manifest.map((e) => e.slug);
  console.log(
    `check:visual running ${manifest.length} manifest pages (${slugsChecked.join(", ")}) with ${VISUAL_PAGE_WORKERS} workers`
  );

  await runPool(
    VISUAL_PAGE_WORKERS,
    manifest.map((entry) => () => checkManifestEntry(context, entry))
  );

  const slugInteractionJobs = [];
  for (const w of CHAR_CHECK_WIDTHS) {
    slugInteractionJobs.push(() =>
      withPage(context, (page) => checkCoyoteIdleHeight(page, w, w === 390 ? 844 : 900))
    );
    slugInteractionJobs.push(() =>
      withPage(context, (page) => checkCoyoteJumpApex(page, w, w === 390 ? 844 : 900))
    );
    slugInteractionJobs.push(() =>
      withPage(context, (page) => checkHitstopSpark(page, w, w === 390 ? 844 : 900))
    );
    slugInteractionJobs.push(() =>
      withPage(context, (page) => checkImpactPlayStrike(page, w, w === 390 ? 844 : 900))
    );
    slugInteractionJobs.push(() =>
      withPage(context, (page) => checkCapTheoremInteractions(page, w, w === 390 ? 844 : 900))
    );
    slugInteractionJobs.push(() =>
      withPage(context, (page) => checkDarkPatternInteractions(page, w, w === 390 ? 844 : 900))
    );
    slugInteractionJobs.push(() =>
      withPage(context, (page) => checkExactlyOnceInteractions(page, w, w === 390 ? 844 : 900))
    );
    slugInteractionJobs.push(() =>
      withPage(context, (page) => checkPhantomReadInteractions(page, w, w === 390 ? 844 : 900))
    );
  }
  slugInteractionJobs.push(() => withPage(context, (page) => checkImpactFrameMotion(page)));
  for (const w of [320, 360, 375, 390, 430]) {
    slugInteractionJobs.push(() => withPage(context, (page) => checkPhantomReadStatusOverflow(page, w, 1)));
  }

  await runPool(VISUAL_PAGE_WORKERS, slugInteractionJobs);

  const statusOverflowJobs = [];
  const STATUS_OVERFLOW_WIDTHS = [320, 360, 375, 390];
  for (const w of STATUS_OVERFLOW_WIDTHS) {
    const dprs = w === 320 ? [1, 3] : [1];
    for (const dpr of dprs) {
      statusOverflowJobs.push(async () => {
        const statusCtx = await browser.newContext({
          viewport: { width: w, height: w <= 360 ? 568 : 844 },
          deviceScaleFactor: dpr,
        });
        try {
          await withPage(statusCtx, (page) => checkExactlyOnceStatusOverflow(page, w, dpr));
        } finally {
          await statusCtx.close().catch(() => {});
        }
      });
    }
  }

  const narrowLedgerJobs = [];
  const NARROW_LEDGER_WIDTHS = [320, 375, 390, 430, 519];
  for (const w of NARROW_LEDGER_WIDTHS) {
    for (const dpr of [1, 3]) {
      narrowLedgerJobs.push(async () => {
        const narrowCtx = await browser.newContext({
          viewport: { width: w, height: 844 },
          deviceScaleFactor: dpr,
        });
        try {
          await withPage(narrowCtx, (page) => checkExactlyOnceNarrowLedger(page, w, dpr));
        } finally {
          await narrowCtx.close().catch(() => {});
        }
      });
    }
  }

  await runPool(VISUAL_PAGE_WORKERS, [...statusOverflowJobs, ...narrowLedgerJobs]);

  await browser.close().catch(() => {});

  const visualWallMs = Date.now() - visualStarted;
  console.log(
    `check:visual wall ${(visualWallMs / 1000).toFixed(1)}s for ${manifest.length} published page(s) (checked: ${slugsChecked.join(", ")})`
  );

  if (errors.length) {
    console.error(`\n${errors.length} visual check(s) failed.`);
    cleanup(1);
    return;
  }
  console.log(`Visual check passed for ${manifest.length} published page(s).`);
  cleanup(0);
}

main().catch((err) => {
  console.error(err);
  cleanup(1);
});