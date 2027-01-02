/** Demo-gate hook for /t/doherty-threshold/. Contract: see AGENTS.md "Demo gate". */

export function invariant({ status, data }) {
  if (!data.dtDtPhase || !status) return null;
  const phase = data.dtDtPhase;
  const mode = data.dtDtMode;
  const lat = Number(data.dtDtLatency);
  const threshold = Number(data.dtDtThreshold);
  if (phase === "running" && data.dtDtInWait === "1" && !/waiting on server/i.test(status)) {
    return "in-wait stage should say waiting on server";
  }
  if (phase === "done") {
    if (!/— done:/.test(status)) return "done phase needs done clause in status";
    if (mode === "snappy" && lat >= threshold && !/flow held/i.test(status)) {
      return "snappy done should mention flow held";
    }
    if (mode === "sluggish" && lat >= threshold && !/breaking|past/i.test(status)) {
      return "sluggish done should mention passing threshold";
    }
    if (Number(data.dtDtTotalWait) !== lat * 5) {
      return `total wait ${data.dtDtTotalWait} should equal 5× latency ${lat}`;
    }
  } else if (/— done:/.test(status)) {
    return `status says done but phase is ${phase}`;
  }
  if (phase === "idle" && Number(data.dtDtTotalWait) > 0) return "idle should zero total wait";
  return null;
}

export default {
  invariant,
  gated: [".dt-status"],
  async ready(ctx) {
    await ctx.waitData((d) => d.dtDtPhase === "idle" && d.dtDtMode === "snappy", "doherty demo ready", 18_000);
  },
  async run(ctx) {
    const doneSnappy = () =>
      ctx.waitData(
        (d) => d.dtDtPhase === "done" && d.dtDtMode === "snappy" && d.dtDtTotalWait === "800",
        "snappy sprint done"
      );
    const doneSluggish = () =>
      ctx.waitData(
        (d) => d.dtDtPhase === "done" && d.dtDtMode === "sluggish" && d.dtDtTotalWait === "3900",
        "sluggish sprint done"
      );

    await ctx.tapHit("run-sprint");
    await doneSnappy();
    await ctx.expectStatusClause({
      selector: ".dt-status",
      strip: /x^/,
      match: /flow held/i,
      what: "snappy flow held",
    });

    await ctx.tapHit("reset");
    await ctx.waitData((d) => d.dtDtPhase === "idle" && d.dtDtTotalWait === "0", "idle after reset");

    await ctx.tapHit("tab-sluggish");
    await ctx.waitData((d) => d.dtDtMode === "sluggish" && d.dtDtPhase === "idle", "sluggish mode");
    await ctx.tapHit("run-sprint");
    await doneSluggish();
    await ctx.expectStatusClause({
      selector: ".dt-status",
      strip: /x^/,
      match: /breaking|past/i,
      what: "sluggish threshold break",
    });
  },
};