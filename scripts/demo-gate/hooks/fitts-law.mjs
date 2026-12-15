/** Demo-gate hook for /t/fitts-law/. Contract: see AGENTS.md "Demo gate". */

export function invariant({ status, data }) {
  if (data.dtFlId === undefined) return null;
  const id = (Number(data.dtFlId) / 100).toFixed(1);
  const est = data.dtFlEstMs;
  if (!status.includes(`ID ${id}`)) return `status lacks ID ${id}`;
  if (!status.includes(`est. ${est} ms`)) return `status lacks est. ${est} ms`;
  const inflight = data.dtFlInFlight === "1";
  if (inflight && !status.includes("1 in flight")) return "in flight but status lacks in-flight clause";
  if (!inflight && data.dtFlPhase === "hit" && !/Hit!/i.test(status)) return "hit phase but status lacks Hit!";
  if (data.dtFlMode === "cramped" && data.dtFlPhase === "idle" && !/Cramped chrome/i.test(status)) {
    return "cramped idle without Cramped chrome label";
  }
  return null;
}

export default {
  invariant,
  gated: [".fl-status"],
  async ready(ctx) {
    await ctx.waitData((d) => d.dtFlPhase === "idle" && d.dtFlId, "scene ready", 18_000);
  },
  async run(ctx) {
    const run = ctx.role("button", /Run trial/i);
    const reset = ctx.role("button", /Reset/i);
    const cramped = ctx.role("radio", /Cramped chrome/i);
    const fitts = ctx.role("radio", /Fitts-friendly/i);

    await ctx.tap(run);
    await ctx.waitData((d) => d.dtFlPhase === "hit" && d.dtFlInFlight === "0", "cramped trial finished");
    await ctx.expectStatusClause({ strip: /ID|est\.|ms/g, match: /Slow path|tiny/i, what: "the slow cramped outcome" });

    await ctx.tap(fitts);
    await ctx.waitData((d) => d.dtFlMode === "fitts" && d.dtFlPhase === "idle", "fitts mode idle");
    const fittsData = await ctx.data();
    const fittsHits = JSON.parse(fittsData.dtHits || "[]");
    const fittsTarget = fittsHits.find((h) => h.id === "target");
    ctx.expect(
      fittsTarget && fittsTarget.h >= 44,
      `fitts-friendly Save target height ${fittsTarget?.h ?? "?"}px should be >= 44px`
    );
    const fittsId = Number(fittsData.dtFlId);
    await ctx.tap(run);
    await ctx.waitData((d) => d.dtFlPhase === "hit", "fitts trial hit");
    await ctx.expectStatusClause({ strip: /ID|est\.|ms/g, match: /thumb zone|Fast tap/i, what: "the fast fitts outcome" });

    await ctx.tap(cramped);
    await ctx.waitData((d) => d.dtFlMode === "cramped" && d.dtFlPhase === "idle", "back to cramped");
    const crampedId = Number((await ctx.data()).dtFlId);
    ctx.expect(crampedId > fittsId, `cramped ID (${crampedId}) should exceed fitts (${fittsId})`);

    await ctx.tapHit("target");
    await ctx.waitData((d) => d.dtFlPhase === "hit", "canvas target tap");
    await ctx.tap(reset);
    await ctx.waitData((d) => d.dtFlPhase === "idle", "reset idle");
  },
};