/** Demo-gate hook for /t/at-least-once/. Contract: see AGENTS.md "Demo gate". */

/** Status counters must match the stage HUD every frame (runs in the page: keep self-contained). */
export function invariant({ status, data }) {
  if (data.dtAloCounter === undefined) return null;
  const inflight = Number(data.dtAloInFlight ?? "0");
  if (!status.includes(`Counter ${data.dtAloCounter}`)) return `status lacks Counter ${data.dtAloCounter}`;
  if (!status.includes(`Broker sends ${data.dtAloBrokerSends}`)) return `status lacks Broker sends ${data.dtAloBrokerSends}`;
  if (!status.includes(`Applied ${data.dtAloApplied}`)) return `status lacks Applied ${data.dtAloApplied}`;
  if (!status.includes(`Skipped ${data.dtAloSkipped}`)) return `status lacks Skipped ${data.dtAloSkipped}`;
  if (inflight > 0) {
    if (!status.includes(`${inflight} in flight`)) return `status lacks ${inflight} in flight`;
    if (status.includes("Last:")) return "last-event clause shown while packets are still in flight";
  } else if (/\d+ in flight/.test(status)) {
    return "stale in-flight count after settle";
  }
  if (Number(data.dtAloSendSeq ?? "0") > 0 && inflight === 0 && !status.includes("Last: order-")) {
    return "settled run has no last-event clause";
  }
  return null;
}

const COUNTERS = /Counter \d+|Broker sends \d+|Applied \d+|Skipped \d+|\d+ in flight/g;

export default {
  invariant,
  gated: [".alo-status"],
  async ready(ctx) {
    await ctx.waitData((d) => d.dtAloCounter === "0", "counter ready", 18_000);
  },
  async run(ctx) {
    const send = ctx.role("button", /Send order event/i);
    const reset = ctx.role("button", /Reset counter/i);
    const settled = (counter) =>
      ctx.waitData(
        new Function("d", `return d.dtAloInFlight === "0" && d.dtAloCounter === "${counter}"`),
        `settled with counter ${counter}`
      );

    await ctx.tap(send);
    await settled(2);
    await ctx.expectStatusClause({
      selector: ".alo-status",
      strip: COUNTERS,
      match: /duplicat|retry duplicat|\+2 total/i,
      what: "the duplicated counter from retry",
    });

    await ctx.tap(ctx.role("radio", /Idempotent/i));
    await ctx.waitData((d) => d.dtAloCounter === "0", "counter reset by mode switch");
    await ctx.tap(send);
    await settled(1);
    await ctx.expectStatusClause({
      selector: ".alo-status",
      strip: COUNTERS,
      match: /dedupe|skipped|once/i,
      what: "the deduped retry",
    });

    await ctx.tap(reset);
    await ctx.waitData((d) => d.dtAloCounter === "0", "counter reset");
  },
};