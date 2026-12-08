#!/usr/bin/env node
import { chromium } from "playwright";
import fs from "node:fs";

const OUT = "/opt/cursor/artifacts";
fs.mkdirSync(OUT, { recursive: true });
const base = "http://127.0.0.1:4321/daily-term";

const pages = [
  ["coyote-desktop.png", `${base}/t/coyote-time/`, { width: 1440, height: 900 }],
  ["coyote-mobile.png", `${base}/t/coyote-time/`, { width: 390, height: 844 }],
  ["hitstop-desktop.png", `${base}/t/hitstop/`, { width: 1440, height: 900 }],
  ["hitstop-mobile.png", `${base}/t/hitstop/`, { width: 390, height: 844 }],
  ["impact-desktop.png", `${base}/t/impact-frame/`, { width: 1440, height: 900 }],
  ["impact-mobile.png", `${base}/t/impact-frame/`, { width: 390, height: 844 }],
  ["archive-desktop.png", `${base}/archive/`, { width: 1440, height: 900 }],
  ["og-coyote.png", `${base}/t/coyote-time/og.png`, { width: 1200, height: 630 }],
  ["og-hitstop.png", `${base}/t/hitstop/og.png`, { width: 1200, height: 630 }],
  ["og-impact.png", `${base}/t/impact-frame/og.png`, { width: 1200, height: 630 }],
];

const browser = await chromium.launch();
for (const [file, url, viewport] of pages) {
  const page = await browser.newPage({ viewport });
  await page.goto(url, { waitUntil: "networkidle" });
  if (file.includes("desktop") && url.includes("/t/")) {
    await page.screenshot({ path: `${OUT}/${file.replace(".png", "-hero.png")}`, fullPage: false });
    const cta = await page.$("#dt-cta");
    if (cta) {
      await cta.scrollIntoViewIfNeeded();
      await page.waitForTimeout(500);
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