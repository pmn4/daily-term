#!/usr/bin/env node
/** Mid-fall canyon backdrop proof shots — preview on :4321 */
import { chromium } from "playwright";
import fs from "node:fs";

const OUT = "/opt/cursor/artifacts";
fs.mkdirSync(OUT, { recursive: true });
const base = "http://localhost:4321/daily-term/t/coyote-time/";

async function midFallShot(page) {
  await page.goto(base, { waitUntil: "networkidle" });
  await page.locator("#dt-demo canvas").waitFor({ state: "visible", timeout: 30_000 });
  await page.waitForTimeout(900);
  // Sprint to the lip, step off (no jump) so the gap + cliff read mid-fall.
  await page.keyboard.down("ArrowRight");
  await page.waitForTimeout(1550);
  await page.waitForTimeout(1400);
  await page.keyboard.up("ArrowRight");
  await page.waitForTimeout(150);
}

const jobs = [
  ["coyote-drop-1440.png", { width: 1440, height: 900 }],
  ["coyote-drop-390.png", { width: 390, height: 844 }],
];

const browser = await chromium.launch();
for (const [file, viewport] of jobs) {
  const page = await browser.newPage({ viewport });
  await midFallShot(page);
  const demo = page.locator("#dt-demo");
  await demo.scrollIntoViewIfNeeded();
  await demo.screenshot({ path: `${OUT}/${file}` });
  console.log("Wrote", file);
}
await browser.close();