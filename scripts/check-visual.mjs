#!/usr/bin/env node
/**
 * Playwright visual/layout regression gate for published term pages.
 * Requires a built site + `astro preview` on PREVIEW_URL (default below).
 */
import { chromium } from "playwright";
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const manifest = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "manifest.json"), "utf8"));
const PREVIEW = process.env.PREVIEW_URL ?? "http://127.0.0.1:4321/daily-term/";
const MANAGE_PREVIEW = process.env.SKIP_PREVIEW !== "1";

const MOBILE_WIDTHS = [360, 390, 430];
const DESKTOP_WIDTHS = [1280, 1440, 1920];
const CHAR_CHECK_WIDTHS = [390, 1440];
const CHAR_HEIGHT_MIN = 0.12;
const CHAR_HEIGHT_MAX = 0.75;

const errors = [];

function fail(msg) {
  errors.push(msg);
  console.error("FAIL:", msg);
}

async function waitForPreview(url, timeoutMs = 60000) {
  const base = url.replace(/\/$/, "");
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    try {
      const res = await fetch(base + "/");
      if (res.ok || res.status === 304) return;
    } catch {
      /* retry */
    }
    await new Promise((r) => setTimeout(r, 400));
  }
  throw new Error(`Preview did not become ready: ${url}`);
}

function startPreview() {
  const child = spawn("npm", ["run", "preview"], {
    cwd: path.join(__dirname, ".."),
    stdio: ["ignore", "pipe", "pipe"],
    env: { ...process.env, FORCE_COLOR: "0" },
  });
  return child;
}

async function waitForDemoCanvas(page) {
  await page.locator("#dt-demo").scrollIntoViewIfNeeded();
  await page.waitForSelector("#dt-demo canvas", { timeout: 20000 });
}

async function primeDemo(page, slug) {
  await waitForDemoCanvas(page);
  await page.waitForTimeout(1600);
  if (slug === "coyote-time") {
    await page.keyboard.down("ArrowRight");
    await page.waitForTimeout(500);
    await page.keyboard.up("ArrowRight");
  } else if (slug === "hitstop") {
    await page.waitForTimeout(3500);
  } else if (slug === "impact-frame") {
    await page.getByRole("button", { name: /Play strike/i }).click().catch(() => {});
    await page.waitForTimeout(1800);
  }
}

async function checkDemoCharacter(page, slug, width, height) {
  const url = new URL(`t/${slug}/`, PREVIEW).href;
  await page.setViewportSize({ width, height });
  await page.goto(url, { waitUntil: "networkidle" });
  await primeDemo(page, slug);
  await page.waitForTimeout(400);

  const metrics = await page.evaluate(() => {
    const canvas = document.querySelector("#dt-demo canvas, .term-hero__stage canvas");
    if (!canvas) return null;
    const frac = parseFloat(canvas.dataset.dtCharHeightFrac || "0");
    const inBounds = canvas.dataset.dtStageCharInBounds === "1";
  return { frac, inBounds };
  });

  if (!metrics || !metrics.frac) {
    fail(`${slug} @ ${width}px: demo character metrics missing (art still loading?)`);
    return;
  }
  if (!metrics.inBounds) {
    fail(`${slug} @ ${width}px: main character bbox outside stage`);
  }
  if (metrics.frac < CHAR_HEIGHT_MIN || metrics.frac > CHAR_HEIGHT_MAX) {
    fail(
      `${slug} @ ${width}px: character height ${(metrics.frac * 100).toFixed(1)}% of stage (want ${CHAR_HEIGHT_MIN * 100}-${CHAR_HEIGHT_MAX * 100}%)`
    );
  }
}

async function checkPage(page, slug, width, height) {
  const url = new URL(`t/${slug}/`, PREVIEW).href;
  await page.setViewportSize({ width, height });
  await page.goto(url, { waitUntil: "networkidle" });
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
        hr.left < cr.left - 2 ||
        hr.right > cr.right + 2 ||
        hr.width > cr.width + 2;
    }
    const toast = document.getElementById("dt-toast");
    let toastPeek = false;
    if (toast && toast.getAttribute("data-show") !== "true") {
      const tr = toast.getBoundingClientRect();
      toastPeek = tr.top < window.innerHeight && tr.bottom > window.innerHeight - 2;
    }
    return { horizontalOverflow, titleOverflow, toastPeek, scrollWidth: doc.scrollWidth, innerWidth: window.innerWidth };
  });

  if (layout.horizontalOverflow) {
    fail(`${slug} @ ${width}px: horizontal scroll (scrollWidth ${layout.scrollWidth} > ${layout.innerWidth})`);
  }
  if (layout.titleOverflow) {
    fail(`${slug} @ ${width}px: hero h1 overflows .term-hero__copy column`);
  }
  if (layout.toastPeek) {
    fail(`${slug} @ ${width}px: hidden #dt-toast visible in viewport`);
  }
}

let previewProc;
if (MANAGE_PREVIEW) {
  previewProc = startPreview();
  await waitForPreview(PREVIEW);
  console.log("Preview ready:", PREVIEW);
}

const browser = await chromium.launch();
const context = await browser.newContext();

for (const entry of manifest) {
  for (const w of MOBILE_WIDTHS) {
    const page = await context.newPage();
    await checkPage(page, entry.slug, w, 844);
    await page.close();
  }
  for (const w of DESKTOP_WIDTHS) {
    const page = await context.newPage();
    await checkPage(page, entry.slug, w, 900);
    await page.close();
  }
  for (const w of CHAR_CHECK_WIDTHS) {
    const page = await context.newPage();
    await checkDemoCharacter(page, entry.slug, w, w === 390 ? 844 : 900);
    await page.close();
  }
}

await browser.close();
if (previewProc) previewProc.kill("SIGTERM");

if (errors.length) {
  console.error(`\n${errors.length} visual check(s) failed.`);
  process.exit(1);
}
console.log(`Visual check passed for ${manifest.length} published page(s).`);