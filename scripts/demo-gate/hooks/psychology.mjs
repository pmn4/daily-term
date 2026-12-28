/** Demo-gate hook for /t/psychology/. Contract: see AGENTS.md "Demo gate". */

export function invariant({ status, data }) {
  if (data.dtPsyLens === undefined) return null;
  const inflight = data.dtPsyInFlight === "1";
  if (inflight && !status.includes("1 in flight")) return "in flight but status missing in-flight clause";
  if (!inflight && /\b1 in flight\b/.test(status)) return "not in flight but status still claims in flight";
  if (!status.includes(`Progress ${data.dtPsyProgress}`)) return "status missing Progress NN%";
  const lens = data.dtPsyLens;
  if (lens === "attention" && !/Interrupts \d+/.test(status)) return "attention lens missing interrupt count";
  if (lens === "emotion" && !status.includes(`Stress ${data.dtPsyStress}`)) return "emotion lens missing stress";
  if (lens === "habit" && !/Groove \d+\/6/.test(status)) return "habit lens missing groove";
  return null;
}

export default {
  invariant,
  gated: [".psy-status"],
  async ready(ctx) {
    await ctx.waitData((d) => d.dtPsyPose && d.dtPsyProgress, "psychology demo ready", 18_000);
  },
  async run(ctx) {
    const attention = ctx.role("radio", /Attention — pings/i);
    const emotion = ctx.role("radio", /Emotion — hot/i);
    const habit = ctx.role("radio", /Habit — cue/i);
    const shield = ctx.page.locator("label.dt-toggle").filter({ hasText: /Focus shield/i });
    const work = ctx.role("button", /Work burst/i);
    const breathe = ctx.role("button", /Pause .* breathe/i);
    const push = ctx.role("button", /Push through/i);
    const resist = ctx.role("button", /Put phone away/i);
    const reset = ctx.role("button", /^Reset$/i);

    await ctx.tap(attention);
    await ctx.waitData((d) => d.dtPsyLens === "attention", "attention lens");

    await ctx.tap(shield);
    await ctx.tap(work);
    await ctx.waitData(
      (d) =>
        d.dtPsyInFlight === "0" &&
        (Number(d.dtPsyProgress) >= 18 || /deep work|finished/i.test(d.dtPsyLast || "")),
      "work burst settled"
    );
    await ctx.expectStatusClause({
      selector: ".psy-status",
      strip: /Progress \d+%|Interrupts \d+|Focus shield|in flight/g,
      match: /deep work|finished|focus/i,
      what: "the work burst outcome",
    });

    await ctx.tap(emotion);
    await ctx.waitData((d) => d.dtPsyLens === "emotion", "emotion lens");
    await ctx.tap(push);
    await ctx.waitData((d) => /heated|hijack|regulated/i.test(d.dtPsyLast || ""), "emotion outcome");
    await ctx.expectStatusClause({
      selector: ".psy-status",
      strip: /Progress \d+%|Stress \d+%|in flight/g,
      match: /hijack|heated|regulated|mood/i,
      what: "emotional tradeoff",
    });

    await ctx.tap(habit);
    await ctx.waitData((d) => d.dtPsyLens === "habit", "habit lens");
    await ctx.waitData((d) => d.dtPsyCue === "1", "habit cue");
    await ctx.tap(resist);
    await ctx.expectStatusClause({
      selector: ".psy-status",
      strip: /Progress \d+%|Groove \d+\/6|Cue/g,
      match: /autopilot|loop|groove/i,
      what: "habit loop choice",
    });

    await ctx.tap(reset);
    await ctx.waitData((d) => d.dtPsyInFlight === "0", "reset idle");
  },
};