/** Demo-gate hook for /t/simpsons-paradox/. Contract: see AGENTS.md "Demo gate". */

/** Status must name the same winners the chart encodes (runs in the page: keep self-contained). */
export function invariant({ status, data }) {
  if (!data.dtSpView || !status) return null;
  if (data.dtSpView === "overall") {
    if (!/Overall:/i.test(status)) return "overall view but status does not say Overall";
    if (data.dtSpOverallWinner === "B" && !/Treatment B leads/i.test(status)) {
      return "stage overall winner is B but status does not say B leads";
    }
  }
  if (data.dtSpView === "split") {
    if (data.dtSpParadox === "1") {
      if (!/Simpson's paradox/i.test(status)) return "paradox active but status does not name Simpson's paradox";
      if (!/A wins small/i.test(status)) return "status should say A wins small";
    }
  }
  if (data.dtSpParadox === "1" && data.dtSpView === "overall") {
    return "paradox flag set in overall view";
  }
  return null;
}

/** Tab hit rects must be visibly painted (not just published in data-dt-hits). */
async function expectTabsPainted(ctx) {
  const result = await ctx.page.evaluate(() => {
    const canvas = document.querySelector("#dt-demo canvas");
    if (!canvas) return { ok: false, why: "no canvas" };
    const g = canvas.getContext("2d");
    const hits = JSON.parse(canvas.dataset.dtHits || "[]");
    const dpr = canvas.width / canvas.clientWidth;
    const sample = (x, y) => {
      const px = Math.min(canvas.width - 1, Math.max(0, Math.floor(x * dpr)));
      const py = Math.min(canvas.height - 1, Math.max(0, Math.floor(y * dpr)));
      const [r, gg, b, a] = g.getImageData(px, py, 1, 1).data;
      return [r, gg, b, a];
    };
    const l1 = (a, b) =>
      Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]) + Math.abs((a[3] ?? 255) - (b[3] ?? 255));
    /** Terracotta office wall — must not be mistaken for tab chrome. */
    const looksLikeWall = (px) => px[3] >= 200 && px[0] > 118 && px[0] > px[1] + 12 && px[1] > px[2] + 8;
    const looksLikeTabChrome = (px) =>
      px[3] >= 180 &&
      !looksLikeWall(px) &&
      (px[2] >= px[0] + 4 || px[1] >= px[0] - 8 || (px[0] < 95 && px[1] < 95 && px[2] > 70));
    const issues = [];
    for (const id of ["tab-overall", "tab-split"]) {
      const h = hits.find((x) => x.id === id);
      if (!h) {
        issues.push(`${id} missing from dtHits`);
        continue;
      }
      const cx = h.x + h.w / 2;
      const midY = h.y + h.h / 2;
      const inside = [
        sample(cx, midY),
        sample(h.x + Math.min(8, h.w * 0.15), h.y + 6),
        sample(h.x + h.w - Math.min(8, h.w * 0.15), h.y + 6),
      ];
      const outside = [
        sample(Math.max(2, h.x - 10), midY),
        sample(h.x + h.w + 10, midY),
        sample(cx, Math.max(2, h.y - 8)),
      ];
      if (inside.some((px) => px[3] < 12)) issues.push(`${id} inside alpha too low`);
      if (inside.filter(looksLikeTabChrome).length < 2) {
        issues.push(`${id} inside does not look like tab chrome (${inside.join("|")})`);
      }
      if (inside.some(looksLikeWall)) issues.push(`${id} inside samples wall terracotta`);
      let outDiff = 0;
      for (const o of outside) {
        if (l1(o, inside[0]) > 28) outDiff += 1;
      }
      if (outDiff < 2) issues.push(`${id} lacks painted border vs outside (${outDiff}/3)`);
    }
    const overall = hits.find((x) => x.id === "tab-overall");
    const split = hits.find((x) => x.id === "tab-split");
    if (overall && split && canvas.dataset.dtSpView === "overall") {
      const oPx = sample(overall.x + overall.w / 2, overall.y + overall.h / 2);
      const sPx = sample(split.x + split.w / 2, split.y + split.h / 2);
      if (oPx[1] <= sPx[1] + 4) {
        issues.push(`active Overall tab should read greener than Split (${oPx} vs ${sPx})`);
      }
    }
    return { ok: issues.length === 0, issues };
  });
  ctx.expect(result.ok, `tab controls not visibly painted: ${result.issues?.join("; ") || result.why}`);
}

/** Real tab buttons must be focusable and drive split + paradox via keyboard. */
async function expectKeyboardTabSwitch(ctx) {
  const overall = ctx.page.locator("#sp-tab-overall");
  const split = ctx.page.locator("#sp-tab-split");
  await overall.waitFor({ state: "visible", timeout: 12_000 });

  await overall.focus();
  ctx.expect(await overall.evaluate((el) => document.activeElement === el), "Overall tab accepts focus");
  ctx.expect((await overall.getAttribute("aria-selected")) === "true", "Overall aria-selected when active");
  ctx.expect((await split.getAttribute("aria-selected")) === "false", "Split not selected on overall");

  await ctx.page.keyboard.press("ArrowRight");
  await ctx.waitData((x) => x.dtSpView === "split", "ArrowRight → split view");
  ctx.expect(await split.evaluate((el) => document.activeElement === el), "focus follows ArrowRight to split");
  ctx.expect((await split.getAttribute("aria-selected")) === "true", "Split aria-selected after ArrowRight");
  ctx.expect((await overall.getAttribute("aria-selected")) === "false", "Overall unselected after ArrowRight");
  let d = await ctx.data();
  ctx.expect(d.dtSpParadox === "1", "ArrowRight split should activate paradox flag");
  await ctx.expectStatusClause({
    selector: ".sp-status",
    strip: /x^/,
    match: /Simpson's paradox/,
    what: "keyboard paradox status",
  });

  await ctx.page.keyboard.press("ArrowLeft");
  await ctx.waitData((x) => x.dtSpView === "overall", "ArrowLeft → overall view");
  ctx.expect(await overall.evaluate((el) => document.activeElement === el), "focus follows ArrowLeft to overall");
  ctx.expect((await overall.getAttribute("aria-selected")) === "true", "Overall aria-selected after ArrowLeft");
  ctx.expect((await split.getAttribute("aria-selected")) === "false", "Split unselected after ArrowLeft");
  d = await ctx.data();
  ctx.expect(d.dtSpParadox === "0", "overall after ArrowLeft clears paradox flag");

  await split.focus();
  await ctx.page.keyboard.press("Enter");
  await ctx.waitData((x) => x.dtSpView === "split", "keyboard Enter → split view");
  d = await ctx.data();
  ctx.expect(d.dtSpParadox === "1", "Enter on split should activate paradox flag");
}

export default {
  invariant,
  gated: [".sp-status"],
  async ready(ctx) {
    await ctx.waitData((d) => d.dtSpView === "overall", "simpsons demo ready", 18_000);
    await ctx.waitData((d) => !!d.dtSpStatus, "status painted", 18_000);
    await ctx.waitData(
      (d) => (d.dtHits || "").includes("tab-overall"),
      "tab hit rects published",
      18_000
    );
    await expectTabsPainted(ctx);
  },
  async run(ctx) {
    const data = async () => ctx.data();
    await expectTabsPainted(ctx);
    await ctx.tapHit("tab-overall");
    await ctx.page.waitForTimeout(120);
    let d = await data();
    ctx.expect(d.dtSpView === "overall" && d.dtSpOverallWinner === "B", `overall should show B ahead (got view=${d.dtSpView} winner=${d.dtSpOverallWinner})`);
    await ctx.expectStatusClause({ selector: ".sp-status", strip: /x^/, match: /Treatment B leads/, what: "B winning overall" });

    await ctx.tapHit("tab-split");
    await ctx.waitData((x) => x.dtSpView === "split", "split view");
    d = await data();
    ctx.expect(d.dtSpSmallWinner === "A" && d.dtSpLargeWinner === "A", `both segments should favor A (small=${d.dtSpSmallWinner} large=${d.dtSpLargeWinner})`);
    ctx.expect(d.dtSpParadox === "1", "split view should activate paradox");
    await ctx.expectStatusClause({ selector: ".sp-status", strip: /x^/, match: /Simpson's paradox/, what: "Simpson's paradox" });

    await ctx.tapHit("tab-overall");
    await ctx.waitData((x) => x.dtSpView === "overall", "back to overall");
    d = await data();
    ctx.expect(d.dtSpParadox === "0", "overall view must clear paradox flag");

    await expectKeyboardTabSwitch(ctx);
  },
};