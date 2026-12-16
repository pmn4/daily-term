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

export default {
  invariant,
  gated: [".sp-status"],
  async ready(ctx) {
    await ctx.waitData((d) => d.dtSpView === "overall", "simpsons demo ready", 18_000);
    await ctx.waitData((d) => !!d.dtSpStatus, "status painted", 18_000);
  },
  async run(ctx) {
    const data = async () => ctx.data();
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