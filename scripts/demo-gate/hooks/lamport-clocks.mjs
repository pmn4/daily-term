/** Demo-gate hook for /t/lamport-clocks/. Contract: see AGENTS.md "Demo gate". */

export function invariant({ status, data }) {
  if (data.dtLcClockA === undefined) return null;
  const inflight = Number(data.dtLcInFlight ?? "0");
  if (!status.includes(`A=${data.dtLcClockA}`)) return `status lacks A=${data.dtLcClockA}`;
  if (!status.includes(`B=${data.dtLcClockB}`)) return `status lacks B=${data.dtLcClockB}`;
  if (!status.includes(`C=${data.dtLcClockC}`)) return `status lacks C=${data.dtLcClockC}`;
  const order = data.dtLcOrder ?? "";
  if (order && !status.includes(order)) return `status lacks global order ${order}`;
  if (inflight > 0) {
    if (!status.includes(`${inflight} message`)) return `status lacks ${inflight} in flight`;
    if (status.includes("Last:")) return "last clause shown while a message is still in flight";
  } else if (/\d+ message/.test(status)) {
    return "stale in-flight text after settle";
  }
  if (Number(data.dtLcEvents ?? "0") > 0 && inflight === 0 && !status.includes("Last:")) {
    return "settled run has no Last clause";
  }
  return null;
}

const COUNTERS = /Clocks A=\d+ B=\d+ C=\d+|Global order:[^—]*/g;

export default {
  invariant,
  gated: [".lc-status"],
  async ready(ctx) {
    await ctx.waitData((d) => d.dtLcClockA === "0", "clocks ready", 18_000);
  },
  async run(ctx) {
    const localA = ctx.role("button", /Local event A/i);
    const localB = ctx.role("button", /Local event B/i);
    const localC = ctx.role("button", /Local event C/i);
    const sendAb = ctx.role("button", /Send A → B/i);
    const reset = ctx.role("button", /Reset timeline/i);
    const settled = () => ctx.waitData((d) => d.dtLcInFlight === "0", "no messages in flight");

    await ctx.tap(localA);
    await ctx.tap(localB);
    await settled();
    await ctx.expectStatusClause({
      selector: ".lc-status",
      strip: COUNTERS,
      match: /concurrent/i,
      what: "concurrent locals without a shared clock",
    });

    await ctx.tap(sendAb);
    await settled();
    await ctx.expectStatusClause({
      selector: ".lc-status",
      strip: COUNTERS,
      match: /happened-after|receiver|message/i,
      what: "the causal bump on receive",
    });

    await ctx.tap(reset);
    await ctx.waitData((d) => d.dtLcClockC === "0" && d.dtLcInFlight === "0", "clean slate for overlap");

    // Local events must apply while a message is still in flight (no silent drop).
    await ctx.tap(sendAb);
    await ctx.waitData((d) => d.dtLcInFlight === "1", "A→B in flight");
    await ctx.tap(localC);
    await ctx.waitData((d) => Number(d.dtLcClockC) >= 1, "C increments during in-flight send");

    await settled();
    await ctx.tap(reset);
    await ctx.waitData((d) => d.dtLcClockA === "0" && d.dtLcEvents === "0", "timeline reset");
  },
};