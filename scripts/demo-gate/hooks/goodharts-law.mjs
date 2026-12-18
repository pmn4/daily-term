/** Demo-gate hook for /t/goodharts-law/. Contract: see AGENTS.md "Demo gate". */

export function invariant({ status, data }) {
  if (!data.dtGhMode || !status) return null;
  if (data.dtGhMode === "coverage" && data.dtGhGoodhart === "1") {
    if (!/Goodhart's Law/i.test(status)) return "coverage gaming but status does not name Goodhart's Law";
    if (!/98%|9[0-9]%/.test(status) && !/hits/i.test(status)) {
      return "coverage target should mention high coverage in status";
    }
  }
  if (data.dtGhMode === "velocity" && data.dtGhGoodhart === "1") {
    if (!/incidents climb|divorced from value/i.test(status)) {
      return "velocity gaming but status does not describe divorced measure";
    }
  }
  if (data.dtGhMode === "outcomes" && /Goodhart's Law/i.test(status)) {
    return "outcomes mode should not claim Goodhart yet";
  }
  const cov = parseInt(data.dtGhCoverage || "0", 10);
  const out = parseInt(data.dtGhOutcome || "0", 10);
  if (data.dtGhMode === "coverage" && cov > 92 && out > 55) {
    return "coverage mode should show collapsed outcome score";
  }
  return null;
}

async function expectEngineerClearOfBars(ctx, modeLabel) {
  const layout = await ctx.page.evaluate(() => {
    const canvas = document.querySelector("#dt-demo canvas");
    if (!canvas) return { ok: false, why: "missing canvas" };
    if (canvas.dataset.dtGhLayoutOk !== "1") {
      const char = canvas.dataset.dtGhCharBox;
      const bars = canvas.dataset.dtGhBarBoxes;
      return { ok: false, why: `layout overlap or missing boxes (char=${!!char} bars=${!!bars})` };
    }
    const frac = parseFloat(canvas.dataset.dtCharHeightFrac || "0");
    if (!(frac >= 0.26 && frac <= 0.58)) {
      return { ok: false, why: `engineer height frac ${frac.toFixed(3)} outside 0.26-0.58` };
    }
    return { ok: true, frac };
  });
  ctx.expect(layout.ok, `${modeLabel}: engineer/bar layout — ${layout.why || JSON.stringify(layout)}`);
}

/** Canvas must keep CSS width and show real painted content (not a cleared bitmap). */
async function expectCanvasPaintedAndStable(ctx, modeLabel) {
  await ctx.page.waitForTimeout(400);
  const result = await ctx.page.evaluate(async () => {
    const canvas = document.querySelector("#dt-demo canvas");
    const stage = document.querySelector(".gh-stage");
    if (!canvas || !stage) return { ok: false, why: "missing canvas or stage" };
    const wStart = canvas.clientWidth;
    const stageW = stage.clientWidth;
    await new Promise((r) => setTimeout(r, 2200));
    const wEnd = canvas.clientWidth;
    const g = canvas.getContext("2d");
    if (!g) return { ok: false, why: "no 2d context" };
    const samples = new Set();
    let opaqueCount = 0;
    const w = canvas.width;
    const h = canvas.height;
    if (w < 8 || h < 8) return { ok: false, why: `backing store too small ${w}x${h}` };
    const xs = [0.2, 0.35, 0.5, 0.65, 0.8, 0.25, 0.55, 0.75];
    const ys = [0.25, 0.4, 0.55, 0.7, 0.35, 0.6, 0.5, 0.45];
    for (let i = 0; i < xs.length; i++) {
      const px = Math.min(w - 1, Math.max(0, Math.floor(w * xs[i])));
      const py = Math.min(h - 1, Math.max(0, Math.floor(h * ys[i])));
      const [r, gg, b, a] = g.getImageData(px, py, 1, 1).data;
      samples.add(`${r},${gg},${b},${a}`);
      if (a > 48) opaqueCount += 1;
    }
    const widthStable = wStart > 32 && wEnd > 32 && Math.abs(wEnd - wStart) <= 1;
    const fillsStage = wEnd >= Math.max(32, stageW - 6);
    const varied = samples.size >= 4;
    const painted = opaqueCount >= 5;
    const issues = [];
    if (!widthStable) issues.push(`width drift ${wStart}->${wEnd} (stage ${stageW})`);
    if (!fillsStage) issues.push(`canvas ${wEnd}px vs stage ${stageW}px`);
    if (!varied) issues.push(`flat pixels (${samples.size} unique colors)`);
    if (!painted) issues.push(`too transparent (${opaqueCount}/8 opaque samples)`);
    return { ok: issues.length === 0, issues, wStart, wEnd, stageW, unique: samples.size, opaqueCount };
  });
  ctx.expect(
    result.ok,
    `${modeLabel}: canvas stable/painted — ${result.issues?.join("; ") || result.why || JSON.stringify(result)}`
  );
}

async function tapTab(ctx, which) {
  const hitId = `tab-${which}`;
  if (ctx.touch) {
    await ctx.tapHit(hitId);
  } else {
    const pt = await ctx.page.evaluate((id) => {
      const c = document.querySelector("#dt-demo canvas");
      const hits = JSON.parse(c?.dataset.dtHits || "[]");
      const h = hits.find((x) => x.id === id);
      if (!c || !h) return null;
      const r = c.getBoundingClientRect();
      return { x: r.left + h.x + h.w / 2, y: r.top + h.y + h.h / 2 };
    }, hitId);
    ctx.expect(!!pt, `hit rect for ${hitId}`);
    await ctx.page.mouse.click(pt.x, pt.y);
    await ctx.page.waitForTimeout(350);
  }
}

export default {
  invariant,
  gated: [".gh-status"],
  async ready(ctx) {
    await ctx.waitData((d) => d.dtGhMode === "outcomes", "goodharts demo ready", 18_000);
    await ctx.waitData((d) => !!d.dtGhStatus, "status painted", 18_000);
    await ctx.waitData((d) => (d.dtHits || "").includes("tab-coverage"), "tab hits", 18_000);
    await ctx.waitData((d) => d.dtGhLayoutOk === "1", "engineer clear of bars", 18_000);
    await ctx.page.locator("#gh-tab-coverage").waitFor({ state: "visible", timeout: 18_000 });
    await ctx.page.waitForTimeout(2500);
    await expectCanvasPaintedAndStable(ctx, "after load");
    await expectEngineerClearOfBars(ctx, "after load");
  },
  async run(ctx) {
    const pageErrors = [];
    const onPageError = (err) => pageErrors.push(err.message || String(err));
    ctx.page.on("pageerror", onPageError);

    try {
      await tapTab(ctx, "outcomes");
      await ctx.waitData((d) => d.dtGhMode === "outcomes", "outcomes tab");
      await expectCanvasPaintedAndStable(ctx, "outcomes");
      await expectEngineerClearOfBars(ctx, "outcomes");
      await ctx.expectStatusClause({
        selector: ".gh-status",
        strip: /x^/,
        match: /Outcomes lead/,
        what: "outcomes framing",
      });

      await tapTab(ctx, "coverage");
      await ctx.waitData((d) => d.dtGhMode === "coverage", "coverage tab");
      await ctx.waitData((d) => parseInt(d.dtGhCoverage || "0", 10) >= 95, "coverage bar climbs");
      await ctx.waitData((d) => d.dtGhGoodhart === "1", "goodhart flag on coverage");
      await expectCanvasPaintedAndStable(ctx, "coverage");
      await expectEngineerClearOfBars(ctx, "coverage");
      await ctx.expectStatusClause({
        selector: ".gh-status",
        strip: /x^/,
        match: /Goodhart's Law/,
        what: "Goodhart on coverage",
      });

      await tapTab(ctx, "velocity");
      await ctx.waitData((d) => d.dtGhMode === "velocity", "velocity tab");
      await ctx.waitData((d) => parseInt(d.dtGhVelocity || "0", 10) >= 95, "velocity bar climbs");
      await expectCanvasPaintedAndStable(ctx, "velocity");
      await expectEngineerClearOfBars(ctx, "velocity");
      await ctx.expectStatusClause({
        selector: ".gh-status",
        strip: /x^/,
        match: /Velocity is the target/,
        what: "velocity target status",
      });
    } finally {
      ctx.page.off("pageerror", onPageError);
      ctx.expect(pageErrors.length === 0, `pageerror(s): ${pageErrors.join(" | ")}`);
    }
  },
};