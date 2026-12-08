#!/usr/bin/env node
/** Short demo clips for artifact report — requires preview on :4321 */
import { chromium, devices } from "playwright";
import fs from "node:fs";
import path from "node:path";

const OUT = "/opt/cursor/artifacts";
fs.mkdirSync(OUT, { recursive: true });

const pages = [
  { file: "demo-coyote.webm", url: "/daily-term/t/coyote-time/", actions: async (page) => {
    await page.waitForTimeout(800);
    await page.keyboard.down("ArrowRight");
    await page.waitForTimeout(600);
    await page.keyboard.up("ArrowRight");
    await page.waitForTimeout(400);
    await page.keyboard.press("ArrowRight");
    await page.waitForTimeout(500);
    await page.keyboard.press("Space");
    await page.waitForTimeout(2000);
  }},
  { file: "demo-hitstop.webm", url: "/daily-term/t/hitstop/", actions: async (page) => {
    const slider = page.locator('input[type="range"]');
    await slider.fill("18");
    await page.waitForTimeout(6000);
    await slider.fill("4");
    await page.waitForTimeout(6000);
  }},
  { file: "demo-impact.webm", url: "/daily-term/t/impact-frame/", actions: async (page) => {
    await page.getByRole("button", { name: /Play strike/i }).click();
    await page.waitForTimeout(3500);
  }},
];

const base = "http://127.0.0.1:4321";

const browser = await chromium.launch();
for (const job of pages) {
  const context = await browser.newContext({
    ...devices["Desktop Chrome"],
    recordVideo: { dir: OUT, size: { width: 1280, height: 720 } },
  });
  const page = await context.newPage();
  await page.goto(base + job.url, { waitUntil: "networkidle" });
  await job.actions(page);
  await page.waitForTimeout(500);
  await context.close();
  const vids = fs.readdirSync(OUT).filter((f) => f.endsWith(".webm") && !pages.some((p) => p.file === f));
  const latest = vids.sort().pop();
  if (latest) {
    fs.renameSync(path.join(OUT, latest), path.join(OUT, job.file));
    console.log("Wrote", job.file);
  }
}
await browser.close();