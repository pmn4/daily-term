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
    const issues = [];
    for (const id of ["tab-overall", "tab-split"]) {
      const h = hits.find((x) => x.id === id);
      if (!h) {
        issues.push(`${id} missing from dtHits`);
        continue;
      }
      const cx = h.x + h.w / 2;
      const cy = h.y + h.h / 2;
      const tabPx = sample(cx, cy);
      const officePx = sample(Math.max(6, h.x - 28), cy);
      if (tabPx[3] < 12) issues.push(`${id} centre alpha ${tabPx[3]}`);
      if (l1(tabPx, officePx) < 22) issues.push(`${id} centre blends with stage (${tabPx} vs ${officePx})`);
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
  },
};