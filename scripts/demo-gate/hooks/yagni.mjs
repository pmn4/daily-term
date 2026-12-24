/** Demo-gate hook for /t/yagni/. Contract: see AGENTS.md "Demo gate". */

export function invariant({ status, data }) {
  if (!data.dtYgMode || !status) return null;
  const shipped = data.dtYgShipped === "1";
  const loc = parseInt(data.dtYgLoc || "0", 10);
  const layers = parseInt(data.dtYgLayers || "0", 10);

  if (data.dtYgMode === "yagni") {
    if (!shipped) return "yagni mode should show shipped build";
    if (loc > 80) return `yagni mode LOC ${loc} unexpectedly high`;
    if (layers > 2) return `yagni mode layers ${layers} unexpectedly high`;
    if (!/YAGNI:|shipped/i.test(status)) return "yagni status should mention ship/YAGNI";
  }

  if (data.dtYgMode === "speculate") {
    if (shipped) return "speculate mode must not show shipped";
    if (loc < 200) return `speculate LOC ${loc} should reflect over-build`;
    if (layers < 5) return `speculate layers ${layers} should stack`;
    if (!/not shipped|YAGNI says wait/i.test(status)) return "speculate status should say not shipped";
    if (/shipped.*need met/i.test(status)) return "speculate status contradicts shelfed stage";
  }

  if (data.dtYgStory === "prefs" && data.dtYgMode === "speculate" && loc < 400) {
    return "prefs speculate story should exceed csv speculative LOC";
  }
  return null;
}

async function tapTab(ctx, id) {
  if (ctx.touch) {
    await ctx.tapHit(id);
  } else {
    const pt = await ctx.page.evaluate((hitId) => {
      const c = document.querySelector("#dt-demo canvas");
      const hits = JSON.parse(c?.dataset.dtHits || "[]");
      const h = hits.find((x) => x.id === hitId);
      if (!c || !h) return null;
      const r = c.getBoundingClientRect();
      return { x: r.left + h.x + h.w / 2, y: r.top + h.y + h.h / 2 };
    }, id);
    ctx.expect(!!pt, `hit rect for ${id}`);
    await ctx.page.mouse.click(pt.x, pt.y);
    await ctx.page.waitForTimeout(350);
  }
}

export default {
  invariant,
  gated: [".yg-status"],
  async ready(ctx) {
    await ctx.waitData((d) => d.dtYgMode === "yagni" && d.dtYgShipped === "1", "yagni demo ready", 18_000);
    await ctx.waitData((d) => (d.dtHits || "").includes("tab-speculate"), "tab hits", 18_000);
    await ctx.page.locator("#yg-tab-yagni").waitFor({ state: "visible", timeout: 18_000 });
    await ctx.page.waitForTimeout(1200);
  },
  async run(ctx) {
    await ctx.expectStatusClause({
      selector: ".yg-status",
      strip: /x^/,
      match: /YAGNI:/,
      what: "default yagni framing",
    });

    await tapTab(ctx, "tab-speculate");
    await ctx.waitData((d) => d.dtYgMode === "speculate", "speculate tab");
    await ctx.waitData((d) => d.dtYgShipped === "0", "shelved build");
    await ctx.waitData((d) => parseInt(d.dtYgLayers || "0", 10) >= 6, "layers stacked");
    await ctx.expectStatusClause({
      selector: ".yg-status",
      strip: /x^/,
      match: /not shipped/,
      what: "speculative shelf",
    });

    await tapTab(ctx, "story-prefs");
    await ctx.waitData((d) => d.dtYgStory === "prefs", "prefs story");
    await ctx.waitData((d) => parseInt(d.dtYgLoc || "0", 10) >= 500, "prefs speculative LOC");

    await tapTab(ctx, "tab-yagni");
    await ctx.waitData((d) => d.dtYgMode === "yagni" && d.dtYgShipped === "1", "back to yagni shipped");
    await ctx.expectStatusClause({
      selector: ".yg-status",
      strip: /x^/,
      match: /no speculative shelf/,
      what: "yagni payoff line",
    });
  },
};