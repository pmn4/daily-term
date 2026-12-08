#!/usr/bin/env node
import { chromium } from "playwright";
import fs from "node:fs";

const OUT = "/opt/cursor/artifacts";
fs.mkdirSync(OUT, { recursive: true });
const base = "http://127.0.0.1:4321/daily-term";

async function primeDemo(page, slug) {
  await page.waitForTimeout(1200);
  if (slug === "coyote-time") {
    await page.keyboard.down("ArrowRight");
    await page.waitForTimeout(400);
    await page.keyboard.press("Space");
    await page.waitForTimeout(600);
    await page.keyboard.up("ArrowRight");
  } else if (slug === "hitstop") {
    await page.waitForTimeout(4500);
  } else if (slug === "impact-frame") {
    await page.getByRole("button", { name: /Play strike/i }).click().catch(() => {});
    await page.waitForTimeout(2200);
  }
}

const pages = [
  ["coyote-desktop.png", `${base}/t/coyote-time/`, { width: 1440, height: 900 }, "coyote-time"],
  ["coyote-mobile.png", `${base}/t/coyote-time/`, { width: 390, height: 844 }, "coyote-time"],
  ["hitstop-desktop.png", `${base}/t/hitstop/`, { width: 1440, height: 900 }, "hitstop"],
  ["hitstop-mobile.png", `${base}/t/hitstop/`, { width: 390, height: 844 }, "hitstop"],
  ["impact-desktop.png", `${base}/t/impact-frame/`, { width: 1440, height: 900 }, "impact-frame"],
  ["impact-mobile.png", `${base}/t/impact-frame/`, { width: 390, height: 844 }, "impact-frame"],
  ["archive-desktop.png", `${base}/archive/`, { width: 1440, height: 900 }, null],
  ["og-coyote.png", `${base}/t/coyote-time/og.png`, { width: 1200, height: 630 }, null],
  ["og-hitstop.png", `${base}/t/hitstop/og.png`, { width: 1200, height: 630 }, null],
  ["og-impact.png", `${base}/t/impact-frame/og.png`, { width: 1200, height: 630 }, null],
];

const browser = await chromium.launch();
for (const [file, url, viewport, slug] of pages) {
  const page = await browser.newPage({ viewport });
  await page.goto(url, { waitUntil: "networkidle" });
  if (slug) await primeDemo(page, slug);
  if (file.includes("desktop") && url.includes("/t/")) {
    await page.screenshot({ path: `${OUT}/${file.replace(".png", "-hero.png")}`, fullPage: false });
    const cta = await page.$("#dt-cta");
    if (cta) {
      await cta.scrollIntoViewIfNeeded();
      await page.waitForTimeout(400);
    }
    await page.screenshot({ path: `${OUT}/${file.replace(".png", "-cta.png")}`, fullPage: false });
    await page.screenshot({ path: `${OUT}/${file}`, fullPage: true });
  } else if (file.includes("mobile") && url.includes("/t/")) {
    await page.screenshot({ path: `${OUT}/${file}`, fullPage: true });
  } else {
    await page.screenshot({ path: `${OUT}/${file}` });
  }
  console.log("Wrote", file);
}
await browser.close();