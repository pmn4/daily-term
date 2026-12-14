/** Demo-gate hook for /t/exactly-once/. Contract: see AGENTS.md "Demo gate". */

/** Status counters must match the stage counters every frame (runs in the page: keep self-contained). */
export function invariant({ status, data }) {
  if (data.dtEoLedger === undefined) return null;
  const inflight = Number(data.dtEoInFlight ?? "0");
  const dollars = (Number(data.dtEoLedger) / 100).toFixed(2);
  if (!status.includes(`$${dollars} on ledger`)) return `status lacks $${dollars} on ledger`;
  if (!status.includes(`Applied ${data.dtEoApplied}`)) return `status lacks Applied ${data.dtEoApplied}`;
  if (!status.includes(`Lost ${data.dtEoLost}`)) return `status lacks Lost ${data.dtEoLost}`;
  if (!status.includes(`Deduped ${data.dtEoDupBlocked}`)) return `status lacks Deduped ${data.dtEoDupBlocked}`;
  if (inflight > 0) {
    if (!status.includes(`${inflight} in flight`)) return `status lacks ${inflight} in flight`;
    if (status.includes("Last:")) return "last-event clause shown while packets are still in flight";
  } else if (/\d+ in flight/.test(status)) {
    return "stale in-flight count after settle";
  }
  if (Number(data.dtEoSendSeq ?? "0") > 0 && inflight === 0 && !status.includes("Last: pay-")) {
    return "settled run has no last-event clause";
  }
  return null;
}

const COUNTERS = /\$[\d,.]+ on ledger|\b(Applied|Lost|Deduped)\s+\d+|\d+ in flight/g;

export default {
  invariant,
  gated: [".eo-status"],
  async ready(ctx) {
    await ctx.waitData((d) => d.dtEoLedger === "0", "ledger ready", 18_000);
  },
  async run(ctx) {
    const publish = ctx.role("button", /Publish payment event/i);
    const reset = ctx.role("button", /Reset ledger/i);
    const settled = (ledger) => ctx.waitData(new Function("d", `return d.dtEoInFlight === "0" && d.dtEoLedger === "${ledger}"`), `settled run with ledger ${ledger}`);

    // At-least-once (default): the retry double-applies, and the status must say so (not just "Applied 2").
    await ctx.tap(publish);
    await settled(2000);
    await ctx.expectStatusClause({ selector: ".eo-status", strip: COUNTERS, match: /duplicat|double/i, what: "the duplicated charge" });

    // Exactly-once: retry deduped.
    await ctx.tap(ctx.role("radio", /Exactly-once/i));
    await ctx.waitData((d) => d.dtEoLedger === "0", "ledger reset by mode switch");
    await ctx.tap(publish);
    await settled(1000);

    // At-most-once: a lost event must be named after the run settles, not just counted.
    await ctx.tap(ctx.role("radio", /At-most-once/i));
    await ctx.tap(publish);
    await ctx.tap(publish);
    await ctx.waitData((d) => d.dtEoInFlight === "0" && Number(d.dtEoLost) >= 1, "settled run with a lost event");
    await ctx.expectStatusClause({ selector: ".eo-status", strip: COUNTERS, match: /\blost\b/i, what: "the lost event" });

    await ctx.tap(reset);
    await ctx.waitData((d) => d.dtEoLedger === "0", "ledger reset");
  },
};
