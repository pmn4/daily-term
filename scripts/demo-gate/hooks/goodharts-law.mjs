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

async function clickTab(ctx, which) {
  await ctx.page.evaluate((id) => {
    document.querySelector(`#gh-tab-${id}`)?.click();
  }, which);
  await ctx.page.waitForTimeout(250);
}

export default {
  invariant,
  gated: [".gh-status"],
  async ready(ctx) {
    await ctx.waitData((d) => d.dtGhMode === "outcomes", "goodharts demo ready", 18_000);
    await ctx.waitData((d) => !!d.dtGhStatus, "status painted", 18_000);
    await ctx.waitData((d) => (d.dtHits || "").includes("tab-coverage"), "tab hits", 18_000);
    await ctx.page.locator("#gh-tab-coverage").waitFor({ state: "visible", timeout: 18_000 });
  },
  async run(ctx) {
    await clickTab(ctx, "outcomes");
    await ctx.waitData((d) => d.dtGhMode === "outcomes", "outcomes tab");
    await ctx.expectStatusClause({
      selector: ".gh-status",
      strip: /x^/,
      match: /Outcomes lead/,
      what: "outcomes framing",
    });

    await clickTab(ctx, "coverage");
    await ctx.waitData((d) => d.dtGhMode === "coverage", "coverage tab");
    await ctx.waitData((d) => parseInt(d.dtGhCoverage || "0", 10) >= 95, "coverage bar climbs");
    await ctx.waitData((d) => d.dtGhGoodhart === "1", "goodhart flag on coverage");
    await ctx.expectStatusClause({
      selector: ".gh-status",
      strip: /x^/,
      match: /Goodhart's Law/,
      what: "Goodhart on coverage",
    });

    await clickTab(ctx, "velocity");
    await ctx.waitData((d) => d.dtGhMode === "velocity", "velocity tab");
    await ctx.waitData((d) => parseInt(d.dtGhVelocity || "0", 10) >= 95, "velocity bar climbs");
    await ctx.expectStatusClause({
      selector: ".gh-status",
      strip: /x^/,
      match: /Velocity is the target/,
      what: "velocity target status",
    });

  },
};