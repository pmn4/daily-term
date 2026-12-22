/** Demo-gate hook for /t/jakobs-law/. Contract: see AGENTS.md "Demo gate". */

export function invariant({ status, data }) {
  if (data.dtJlStepsNeeded === undefined) return null;
  const inflight = data.dtJlInFlight === "1";
  if (inflight && !status.includes("1 in flight")) return "in flight but status lacks in-flight clause";
  if (!inflight && data.dtJlPhase === "searching" && status.includes("1 in flight")) {
    return "not in flight but status still claims in flight";
  }
  const step = Number(data.dtJlStep);
  const needed = Number(data.dtJlStepsNeeded);
  if (data.dtJlPhase === "found" && step > 0 && !status.includes(`${step} step`)) {
    return `found at step ${step} but status omits step count`;
  }
  const mis = Number(data.dtJlMissteps);
  if (mis > 0 && !status.includes(`${mis} misstep`)) return `missteps ${mis} not reflected in status`;
  if (data.dtJlMode === "novel" && data.dtJlPhase === "idle" && !/Novel chrome/i.test(status)) {
    return "novel idle without Novel chrome label";
  }
  return null;
}

export default {
  invariant,
  gated: [".jl-status"],
  async ready(ctx) {
    await ctx.waitData((d) => d.dtJlPhase === "idle" && d.dtJlStepsNeeded, "scene ready", 18_000);
  },
  async run(ctx) {
    const find = ctx.role("button", /Find cart/i);
    const reset = ctx.role("button", /Reset/i);
    const novel = ctx.role("radio", /Novel layout/i);
    const familiar = ctx.role("radio", /Familiar layout/i);

    await ctx.tap(find);
    await ctx.waitData((d) => d.dtJlPhase === "found" && d.dtJlInFlight === "0", "novel cart hunt finished");
    await ctx.expectStatusClause({
      strip: /Step|misstep|in flight/g,
      match: /familiarity debt|mental model/i,
      what: "novel chrome outcome",
    });
    const novelMis = Number((await ctx.data()).dtJlMissteps);
    ctx.expect(novelMis >= 2, `novel path should log >=2 missteps, got ${novelMis}`);

    await ctx.tap(familiar);
    await ctx.waitData((d) => d.dtJlMode === "familiar" && d.dtJlPhase === "idle", "familiar idle");
    await ctx.tap(find);
    await ctx.waitData((d) => d.dtJlPhase === "found", "familiar found");
    await ctx.expectStatusClause({
      strip: /Step|misstep/g,
      match: /guesswork|mental model/i,
      what: "familiar chrome outcome",
    });
    const famStep = Number((await ctx.data()).dtJlStep);
    ctx.expect(famStep === 1, `familiar should finish in 1 step, got ${famStep}`);

    await ctx.tap(novel);
    await ctx.waitData((d) => d.dtJlMode === "novel" && d.dtJlPhase === "idle", "back to novel");
    await ctx.tap(reset);
    await ctx.waitData((d) => d.dtJlPhase === "idle" && d.dtJlStep === "0", "reset idle");

    if (ctx.width === 390) {
      const hits = JSON.parse((await ctx.data()).dtHits || "[]");
      for (const h of hits) {
        ctx.expect(
          h.w >= 44 && h.h >= 44,
          `${h.id} published hit ${h.w}×${h.h}px should be >= 44×44 at 390px`
        );
      }
    }

    await ctx.tapHit("cart");
    await ctx.waitData((d) => d.dtJlPhase === "found" && d.dtJlInFlight === "0", "novel direct canvas cart");
    let data = await ctx.data();
    ctx.expect(Number(data.dtJlStep) === 1, `direct cart tap should be 1 step, got ${data.dtJlStep}`);
    ctx.expect(Number(data.dtJlMissteps) === 0, `direct cart tap should log 0 missteps, got ${data.dtJlMissteps}`);

    await ctx.tapHit("decoy");
    await ctx.page.waitForTimeout(350);
    data = await ctx.data();
    ctx.expect(data.dtJlPhase === "found", "decoy tap after found must not leave found phase");
    ctx.expect(Number(data.dtJlStep) === 1, "decoy after found must not advance step");

    await ctx.tap(reset);
    await ctx.waitData((d) => d.dtJlPhase === "idle" && d.dtJlStep === "0", "reset before manual path");
    await ctx.tapHit("decoy");
    await ctx.tapHit("menu");
    await ctx.tapHit("cart");
    await ctx.waitData((d) => d.dtJlPhase === "found", "novel manual decoy-menu-cart path");
    data = await ctx.data();
    ctx.expect(Number(data.dtJlStep) === 3, `manual novel path should be 3 steps, got ${data.dtJlStep}`);
    ctx.expect(Number(data.dtJlMissteps) === 2, `manual novel path should be 2 missteps, got ${data.dtJlMissteps}`);
  },
};