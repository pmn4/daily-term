#!/usr/bin/env node
/** PR proof shots — preview on localhost:4321 */
import { chromium } from "playwright";
import fs from "node:fs";

const OUT = "/opt/cursor/artifacts";
fs.mkdirSync(OUT, { recursive: true });
const base = "http://localhost:4321/daily-term";

async function coyoteIdleShot(page, file, viewport) {
  await page.setViewportSize(viewport);
  await page.goto(`${base}/t/coyote-time/`, { waitUntil: "networkidle" });
  await page.locator("#dt-demo canvas").waitFor({ state: "visible" });
  await page.waitForTimeout(1500);
  await page.locator("#dt-demo").screenshot({ path: `${OUT}/${file}` });
  console.log("Wrote", file);
}

async function coyoteJumpShot(page, file, viewport) {
  await page.setViewportSize(viewport);
  await page.goto(`${base}/t/coyote-time/`, { waitUntil: "networkidle" });
  await page.locator("#dt-demo canvas").waitFor({ state: "visible" });
  await page.waitForTimeout(900);
  await page.keyboard.down("ArrowRight");
  await page.waitForTimeout(400);
  await page.keyboard.up("ArrowRight");
  await page.locator("#dt-demo canvas").click({ position: { x: 80, y: 120 } });
  await page.keyboard.down("Space");
  await page.waitForTimeout(120);
  await page.keyboard.up("Space");
  await page.waitForFunction(() => parseFloat(document.querySelector("#dt-demo canvas")?.dataset.dtCoyoteAirY || "0") < -18);
  await page.waitForTimeout(90);
  await page.locator("#dt-demo").screenshot({ path: `${OUT}/${file}` });
  console.log("Wrote", file);
}

async function hitstopShot(page, file, viewport, phaseMin, phaseMax) {
  await page.setViewportSize(viewport);
  await page.goto(`${base}/t/hitstop/`, { waitUntil: "networkidle" });
  await page.locator("#dt-demo canvas").waitFor({ state: "visible" });
  await page.waitForTimeout(700);
  await page.waitForFunction(
    ({ phaseMin, phaseMax }) => {
      const p = parseFloat(document.querySelector("#dt-demo canvas")?.dataset.dtHitstopPhase || "0");
      return p >= phaseMin && p <= phaseMax;
    },
    { phaseMin, phaseMax },
    { timeout: 15000 }
  );
  await page.waitForTimeout(120);
  await page.locator("#dt-demo").screenshot({ path: `${OUT}/${file}` });
  console.log("Wrote", file);
}

const browser = await chromium.launch();
const page = await browser.newPage();

await coyoteIdleShot(page, "coyote-idle-390.png", { width: 390, height: 844 });
await coyoteJumpShot(page, "coyote-jump-1440.png", { width: 1440, height: 900 });
await coyoteJumpShot(page, "coyote-jump-390.png", { width: 390, height: 844 });
await hitstopShot(page, "hitstop-idle-1440.png", { width: 1440, height: 900 }, 0.12, 0.34);
await hitstopShot(page, "hitstop-hit-1440.png", { width: 1440, height: 900 }, 0.43, 0.5);
await hitstopShot(page, "hitstop-idle-390.png", { width: 390, height: 844 }, 0.12, 0.34);
await hitstopShot(page, "hitstop-hit-390.png", { width: 390, height: 844 }, 0.43, 0.5);

async function impactStepShot(page, file, viewport, steps) {
  await page.setViewportSize(viewport);
  await page.goto(`${base}/t/impact-frame/`, { waitUntil: "networkidle" });
  await page.locator(".imp-stage").waitFor({ state: "visible" });
  await page.waitForTimeout(700);
  for (let i = 0; i < steps; i++) {
    await page.getByRole("button", { name: /Next frame/i }).click();
    await page.waitForTimeout(50);
  }
  await page.locator("#dt-demo").screenshot({ path: `${OUT}/${file}` });
  console.log("Wrote", file);
}

await impactStepShot(page, "impact-frame-windup-390.png", { width: 390, height: 844 }, 6);
await impactStepShot(page, "impact-frame-impact-390.png", { width: 390, height: 844 }, 14);
await impactStepShot(page, "impact-frame-follow-390.png", { width: 390, height: 844 }, 23);

await browser.close();