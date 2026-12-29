/** Demo-gate hook for /t/exposure-bias/. Contract: see AGENTS.md "Demo gate". */

export function invariant({ status, data }) {
  if (data.dtEbMode === undefined) return null;
  const exposed = Number(data.dtEbExposed ?? "0");
  const reward = Number(data.dtEbReward ?? "0");
  const phase = data.dtEbPhase ?? "idle";
  if (!status.includes(`${exposed}/6`)) return `status lacks exposed ${exposed}/6`;
  if (phase === "done") {
    if (!status.includes(`${exposed}/6`) || !status.includes(`reward ${reward}%`)) {
      return `status lacks ${exposed}/6 or reward ${reward}%`;
    }
    if (data.dtEbMode === "logged" && data.dtEbCohort === "1" && data.dtEbBlind === "1") {
      if (!/blind|E\/F|never/i.test(status)) return "logged blind spot not named in status";
    }
  }
  if (phase !== "idle" && Number(data.dtEbRound ?? "0") < 1) return "round not advanced after train";
  return null;
}

const COUNTERS = /EXPOSED \d+\/6|REWARD \d+%|\d+\/6 visible/gi;

export default {
  invariant,
  gated: [".eb-status"],
  async ready(ctx) {
    await ctx.waitData((d) => d.dtEbPhase === "idle", "demo idle", 18_000);
    await ctx.waitData((d) => d.dtEbLayoutOk === "1", "layout regions separated", 12_000);
  },
  async run(ctx) {
    await ctx.tapHit("tab-logged");
    await ctx.waitData((d) => d.dtEbMode === "logged", "logged mode");

    await ctx.tapHit("train");
    await ctx.waitData((d) => d.dtEbPhase === "shift", "training finished");
    await ctx.tapHit("shift");
    await ctx.waitData((d) => d.dtEbCohort === "1", "cohort shifted");
    await ctx.tapHit("score");
    await ctx.waitData((d) => d.dtEbPhase === "done" && d.dtEbBlind === "1", "logged blind deploy");
    await ctx.expectStatusClause({
      selector: ".eb-status",
      strip: COUNTERS,
      match: /blind|A\/B|E\/F/i,
      what: "the blind spot after cohort shift",
    });

    await ctx.tapHit("tab-explore");
    await ctx.waitData((d) => d.dtEbMode === "explore" && d.dtEbPhase === "idle", "explore reset");

    await ctx.tapHit("train");
    await ctx.waitData((d) => d.dtEbPhase === "shift", "explore training done");
    await ctx.tapHit("shift");
    await ctx.tapHit("score");
    await ctx.waitData((d) => d.dtEbPhase === "done" && d.dtEbMode === "explore", "explore scored");
    await ctx.waitData(
      (d) => Number(d.dtEbReward) > 85 && Number(d.dtEbReward) > 75,
      "explore reward beats logged bandit"
    );
    await ctx.expectStatusClause({
      selector: ".eb-status",
      strip: COUNTERS,
      match: /exploration|ranking could move|counterfactual/i,
      what: "exploration benefit",
    });
  },
};