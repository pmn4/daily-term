/** Demo-gate hook for /t/evolutionary-biology/. Contract: see AGENTS.md "Demo gate". */

export function invariant({ status, data }) {
  if (data.dtEvoHabitat === undefined) return null;
  const inflight = data.dtEvoInFlight === "1";
  if (inflight && !/Running generation/.test(status)) return "in flight but status missing running clause";
  if (!inflight && /Running generation/.test(status)) return "not in flight but status still running";
  if (!status.includes(`Gen ${data.dtEvoGen}`)) return "status missing generation";
  if (!status.includes(`Pop ${data.dtEvoPop}`)) return "status missing population";
  const thickPct = data.dtEvoThickPct ?? data.dtEvoLongPct;
  if (!status.includes(`Thick ${thickPct}%`)) return "status missing thick beak percent";
  const food =
    data.dtEvoHabitat === "seeds"
      ? "Hard seeds favor thick crack beaks"
      : "Soft berries favor slender tweezer beaks";
  if (!status.includes(food)) return "status missing habitat food clause";
  return null;
}

export default {
  invariant,
  gated: [".evo-status"],
  async ready(ctx) {
    await ctx.waitData((d) => d.dtEvoPose && d.dtEvoPop, "evolutionary-biology demo ready", 18_000);
  },
  async run(ctx) {
    const berries = ctx.role("radio", /Soft berries/i);
    const seeds = ctx.role("radio", /Hard seeds/i);
    const run = ctx.role("button", /Run generation/i);
    const reset = ctx.role("button", /Reset flock/i);

    await ctx.waitData((d) => d.dtEvoHabitat === "seeds", "default seeds habitat");
    await ctx.tap(run);
    await ctx.waitData((d) => d.dtEvoInFlight === "0" && Number(d.dtEvoGen) >= 1, "generation 1 settled");
    await ctx.expectStatusClause({
      selector: ".evo-status",
      strip: /Gen \d+ · Pop \d+ · Thick \d+%|Hard seeds|Soft berries|Running/gi,
      match: /generation \d+|spread|steady/i,
      what: "selection outcome after a generation",
    });

    await ctx.tap(berries);
    await ctx.waitData((d) => d.dtEvoHabitat === "berries", "berries habitat");
    await ctx.tap(run);
    await ctx.waitData((d) => d.dtEvoInFlight === "0" && Number(d.dtEvoGen) >= 2, "generation 2 settled");

    await ctx.tap(reset);
    await ctx.waitData((d) => d.dtEvoGen === "0" && d.dtEvoInFlight === "0", "reset idle");
  },
};