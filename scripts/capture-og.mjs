#!/usr/bin/env node
/**
 * Capture live demo frames at ?og=1 and write dist/t/<slug>/og.png (1200×630).
 * Fails the process on any missing frame — CI must not deploy without these.
 */
import { chromium } from "playwright";
import { spawn } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import { OG_COPY, gradientSvg, textSvg } from "./og-meta.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, "..");
const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, "manifest.json"), "utf8"));

const PREVIEW_HOST = process.env.PREVIEW_HOST ?? "127.0.0.1";
const PREVIEW_PORT = Number(process.env.PREVIEW_PORT ?? "4321");
const PREVIEW_BASE = process.env.PREVIEW_URL ?? `http://${PREVIEW_HOST}:${PREVIEW_PORT}/daily-term/`;
const MANAGE_PREVIEW = process.env.SKIP_PREVIEW !== "1";
const READY_MS = 25_000;
const VIEWPORT = { width: 1200, height: 630 };

let previewProc = null;

function assertPortFree(host, port) {
  return new Promise((resolve, reject) => {
    const probe = net.createServer();
    probe.once("error", (err) => {
      if (/** @type {NodeJS.ErrnoException} */ (err).code === "EADDRINUSE") {
        reject(new Error(`Port ${port} in use — set SKIP_PREVIEW=1 or stop preview`));
        return;
      }
      reject(err);
    });
    probe.listen(port, host, () => probe.close(() => resolve()));
  });
}

function startPreview() {
  const astroJs = path.join(ROOT, "node_modules", "astro", "astro.js");
  return spawn(
    process.execPath,
    [astroJs, "preview", "--host", PREVIEW_HOST, "--port", String(PREVIEW_PORT), "--base", "/daily-term/"],
    { cwd: ROOT, stdio: "ignore", env: { ...process.env, CI: "1" } }
  );
}

async function waitForPreview(base, timeoutMs) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(base, { signal: AbortSignal.timeout(2000) });
      if (res.ok) return;
    } catch {
      /* retry */
    }
    await new Promise((r) => setTimeout(r, 400));
  }
  throw new Error(`Preview not ready at ${base}`);
}

async function compositeCard(slug, demoPng) {
  const meta = OG_COPY[slug];
  if (!meta) throw new Error(`No OG copy for ${slug}`);

  const demoLayer = await sharp(demoPng)
    .resize(900, 630, { fit: "cover", position: "centre" })
    .png()
    .toBuffer();

  const base = await sharp({
    create: { width: 1200, height: 630, channels: 3, background: { r: 6, g: 8, b: 14 } },
  })
    .png()
    .toBuffer();

  return sharp(base)
    .composite([
      { input: demoLayer, left: 300, top: 0 },
      { input: gradientSvg(meta.gradientWidth), blend: "over" },
      { input: textSvg(meta), blend: "over" },
    ])
    .png()
    .toBuffer();
}

async function captureSlug(page, slug) {
  const url = new URL(`t/${slug}/?og=1`, PREVIEW_BASE).href;
  await page.goto(url, { waitUntil: "domcontentloaded", timeout: READY_MS });
  const ready = page.locator('[data-dt-og-ready="1"]').first();
  await ready.waitFor({ state: "attached", timeout: READY_MS });
  await page.waitForTimeout(500);
  const demo = page.locator("#dt-demo");
  await demo.waitFor({ state: "visible", timeout: 5000 });
  const shot = await demo.screenshot({ type: "png" });
  const outDir = path.join(ROOT, "dist", "t", slug);
  fs.mkdirSync(outDir, { recursive: true });
  const outPath = path.join(outDir, "og.png");
  const card = await compositeCard(slug, shot);
  await sharp(card).toFile(outPath);
  const meta = await sharp(outPath).metadata();
  if (meta.width !== 1200 || meta.height !== 630) {
    throw new Error(`${outPath} is ${meta.width}x${meta.height}, expected 1200x630`);
  }
  console.log("Wrote", outPath);
}

async function main() {
  if (MANAGE_PREVIEW) {
    await assertPortFree(PREVIEW_HOST, PREVIEW_PORT);
    previewProc = startPreview();
    await waitForPreview(PREVIEW_BASE, 45_000);
    console.log("Preview:", PREVIEW_BASE);
  }

  const browser = await chromium.launch();
  const context = await browser.newContext({ viewport: VIEWPORT });
  const page = await context.newPage();

  for (const entry of manifest) {
    await captureSlug(page, entry.slug);
  }

  await browser.close();
  if (previewProc) previewProc.kill("SIGTERM");
}

main().catch((err) => {
  console.error(err);
  if (previewProc) previewProc.kill("SIGTERM");
  process.exit(1);
});