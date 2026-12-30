/** Demo-gate hook for /t/decision-theory/. Contract: see AGENTS.md "Demo gate". */

export function invariant({ status, data }) {
  if (data.dtDtScenario === undefined) return null;
  const inflight = data.dtDtInFlight === "1";
  if (inflight && !/weighing/i.test(status)) return "in flight but status missing weighing clause";
  if (!inflight && /weighing/i.test(status)) return "not in flight but status still weighing";
  if (!status.includes(`EV A ${data.dtDtEvA}`)) return "status missing EV A";
  if (!new RegExp(`\\bB ${data.dtDtEvB}\\b`).test(status)) return "status missing EV B";
  if (!/P\([^)]+\) \d+%/.test(status)) return "status missing probability clause";
  if (data.dtDtChoice === "none" && /\bchose [AB]\b/.test(status)) return "no choice but status claims pick";
  if (data.dtDtChoice !== "none" && !/\bchose [AB]\b/.test(status)) return "choice made but status missing pick";
  return null;
}

export default {
  invariant,
  gated: [".dt-theory-status"],
  async ready(ctx) {
    await ctx.waitData((d) => d.dtDtPose && d.dtDtEvA, "decision-theory demo ready", 18_000);
  },
  async run(ctx) {
    const picnic = ctx.role("radio", /Picnic plan/i);
    const commute = ctx.role("radio", /Commute choice/i);
    const pickA = ctx.role("button", /Pick path A/i);
    const pickB = ctx.role("button", /Pick path B/i);
    const reset = ctx.role("button", /^Reset$/i);
    const slider = ctx.page.locator('.dt-theory-prob input[type="range"]');

    await ctx.tap(picnic);
    await ctx.waitData((d) => d.dtDtScenario === "picnic", "picnic scenario");

    await slider.fill("55");
    await ctx.waitData((d) => d.dtDtProb === "55", "probability 55");

    await ctx.tap(pickA);
    await ctx.waitData((d) => d.dtDtInFlight === "0" && d.dtDtChoice === "a", "pick A settled");
    await ctx.expectStatusClause({
      selector: ".dt-theory-status",
      strip: /EV A \d+ vs B \d+|P\([^)]+\) \d+%|path [AB] wins on paper/gi,
      match: /matches EV|below EV leader/i,
      what: "path A outcome vs EV",
    });

    await ctx.tap(commute);
    await ctx.waitData((d) => d.dtDtScenario === "commute" && d.dtDtChoice === "none", "commute reset");

    await ctx.tap(pickB);
    await ctx.waitData((d) => d.dtDtChoice === "b", "pick B");

    await ctx.tap(reset);
    await ctx.waitData((d) => d.dtDtChoice === "none", "reset idle");
  },
};