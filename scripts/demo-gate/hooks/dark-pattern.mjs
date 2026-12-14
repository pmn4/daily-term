/** Demo-gate hook for /t/dark-pattern/. Contract: see AGENTS.md "Demo gate". */

/** Status must describe the same step/outcome the stage is on (runs in the page: keep self-contained). */
export function invariant({ status, data }) {
  if (data.dtDpStep === undefined) return null;
  const step = Number(data.dtDpStep);
  if (data.dtDpCanceled === "1") return /Canceled cleanly/i.test(status) ? null : `stage canceled but status is not a cancel`;
  if (data.dtDpTrapped === "1") return /Trap sprung/i.test(status) ? null : `stage trapped but status is not a trap`;
  if (data.dtDpPattern === "roach" && step >= 1 && step <= 3) {
    return status.includes(`step ${step}/4`) ? null : `stage is on roach step ${step} but status lacks "step ${step}/4"`;
  }
  return null;
}

export default {
  invariant,
  gated: [".dp-status"],
  canvasMayShift: "picking a non-honest pattern reveals the 'Simulate user taps' fieldset above the canvas (~135px). Reserve that space, then delete this line.",
  async ready(ctx) {
    await ctx.waitData((d) => d.dtDpPose === "calm", "calm pose / demo ready", 18_000);
  },
  async run(ctx) {
    const attempt = ctx.role("button", /Attempt cancel/i);
    const reset = ctx.role("button", /Reset flow/i);
    const pattern = (re) => ctx.role("radio", re);
    const step = async () => Number((await ctx.data()).dtDpStep);
    const flag = async (k) => (await ctx.data())[k] === "1";

    // Honest: modal Confirm (primary) cancels.
    await ctx.tap(attempt);
    await ctx.waitData((d) => d.dtDpStep === "1", "honest modal at step 1");
    await ctx.tapHit("primary");
    ctx.expect(await flag("dtDpCanceled"), "honest: tapping the drawn primary button should cancel");
    await ctx.tap(reset);

    // Roach: Continue = exactly +1 per tap, Back = exactly -1 (never forward / cancel), Continue on step 3 cancels.
    await ctx.tap(pattern(/Roach motel maze/i));
    await ctx.tap(attempt);
    await ctx.waitData((d) => d.dtDpStep === "1", "roach step 1");
    await ctx.tapHit("secondary");
    ctx.expect((await step()) === 1 && !(await flag("dtDpCanceled")), `roach: Back on step 1 must stay on step 1 (got step ${await step()}, canceled=${await flag("dtDpCanceled")})`);
    await ctx.tapHit("primary");
    ctx.expect((await step()) === 2, `roach: Continue on step 1 must go to step 2 (got ${await step()})`);
    await ctx.tapHit("primary");
    ctx.expect((await step()) === 3, `roach: Continue on step 2 must go to step 3 (got ${await step()})`);
    await ctx.tapHit("secondary");
    ctx.expect((await step()) === 2 && !(await flag("dtDpCanceled")), `roach: Back on step 3 must go to step 2 (got ${await step()}, canceled=${await flag("dtDpCanceled")})`);
    await ctx.tapHit("primary");
    await ctx.tapHit("primary");
    ctx.expect(await flag("dtDpCanceled"), "roach: Continue on step 3 should escape (cancel)");
    await ctx.tap(reset);

    // Shame: tiny exit link cancels; the loud primary traps.
    await ctx.tap(pattern(/Confirm shaming/i));
    await ctx.tap(attempt);
    await ctx.waitData((d) => d.dtDpStep === "1", "shame modal at step 1");
    await ctx.tapHit("shameLink");
    ctx.expect(await flag("dtDpCanceled"), "shame: tapping the drawn exit link should cancel");
    await ctx.tap(reset);
    await ctx.tap(attempt);
    await ctx.waitData((d) => d.dtDpStep === "1", "shame modal at step 1 (second pass)");
    await ctx.tapHit("primary");
    ctx.expect(await flag("dtDpTrapped"), "shame: tapping the drawn loud primary should trap");
    await ctx.tap(reset);
  },
};
