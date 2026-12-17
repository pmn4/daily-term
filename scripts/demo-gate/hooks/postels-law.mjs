/** Demo-gate hook for /t/postels-law/. Contract: see AGENTS.md "Demo gate". */

export function invariant({ status, data }) {
  if (data.dtPlAccepted === undefined) return null;
  const inflight = Number(data.dtPlInFlight ?? "0");
  const accepted = data.dtPlAccepted;
  const rejected = data.dtPlRejected;
  const fail = data.dtPlDownstreamFail;
  if (!status.includes(`Gate accepted ${accepted}`)) return `status lacks Gate accepted ${accepted}`;
  if (!status.includes(`Rejected ${rejected}`)) return `status lacks Rejected ${rejected}`;
  if (!status.includes(`Downstream failed ${fail}`)) return `status lacks Downstream failed ${fail}`;
  if (inflight > 0) {
    if (!status.includes(`${inflight} in flight`)) return `status lacks ${inflight} in flight`;
    if (status.includes("Last:")) return "last-event clause while packets still in flight";
  } else if (/\d+ in flight/.test(status)) {
    return "stale in-flight count after settle";
  }
  if (Number(data.dtPlSendSeq ?? "0") > 0 && inflight === 0 && !status.includes("Last:")) {
    return "settled run has no last-event clause";
  }
  return null;
}

const COUNTERS = /Gate accepted \d+|Rejected \d+|Downstream failed \d+|\d+ in flight/g;

export default {
  invariant,
  gated: [".pl-status"],
  async ready(ctx) {
    await ctx.waitData((d) => d.dtPlPose === "idle", "idle pose / demo ready", 18_000);
  },
  async run(ctx) {
    const send = ctx.role("button", /Send through gateway/i);
    const reset = ctx.role("button", /Reset counters/i);
    const parse = (re) => ctx.role("radio", re);
    const payload = (re) => ctx.role("radio", re);
    const settled = () => ctx.waitData((d) => d.dtPlInFlight === "0", "settled flight");

    // Liberal + sloppy: downstream failure must be named, not only counted.
    await ctx.tap(parse(/Liberal — trim/i));
    await ctx.tap(payload(/Sloppy — extra/i));
    await ctx.tap(send);
    await settled();
    await ctx.expectStatusClause({
      selector: ".pl-status",
      strip: COUNTERS,
      match: /downstream failed|strict downstream/i,
      what: "the downstream schema failure",
    });

    // Strict + sloppy: rejected at gateway.
    await ctx.tap(reset);
    await ctx.tap(parse(/Strict — reject/i));
    await ctx.tap(send);
    await settled();
    await ctx.expectStatusClause({
      selector: ".pl-status",
      strip: COUNTERS,
      match: /rejected at strict gateway/i,
      what: "the strict gateway rejection",
    });

    // Conservative clean path delivers.
    await ctx.tap(reset);
    await ctx.tap(payload(/Conservative — schema/i));
    await ctx.tap(parse(/Strict — reject/i));
    await ctx.tap(send);
    await settled();
    await ctx.expectStatusClause({
      selector: ".pl-status",
      strip: COUNTERS,
      match: /delivered end-to-end/i,
      what: "successful end-to-end delivery",
    });
  },
};