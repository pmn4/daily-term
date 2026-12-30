/** Demo-gate hook for /t/decision-theory/. Contract: see AGENTS.md "Demo gate". */

export function invariant({ status, data }) {
  if (data.dtDtScenario === undefined) return null;
  const inflight = data.dtDtInFlight === "1";
  if (inflight && !/Thinking it through/i.test(status)) return "in flight but status missing thinking clause";
  if (!inflight && /Thinking it through/i.test(status)) return "not in flight but status still thinking";
  if (!new RegExp(`Path A scores ${data.dtDtEvA}`, "i").test(status) && !/tie at expected value/i.test(status)) {
    return "status missing EV for path A";
  }
  if (!new RegExp(`path B scores ${data.dtDtEvB}`, "i").test(status)) return "status missing EV for path B";
  if (!/\d+% chance of/.test(status)) return "status missing probability clause";
  if (data.dtDtChoice === "none" && /You chose path/.test(status)) return "no choice but status claims pick";
  if (data.dtDtChoice !== "none" && !/You chose path/.test(status)) return "choice made but status missing pick";
  if (data.dtDtLayoutOk === "0") return "canvas layout regression (text/FX overlap or overflow)";
  return null;
}

export default {
  invariant,
  gated: [".dt-theory-status"],
  async ready(ctx) {
    await ctx.waitData((d) => d.dtDtPose && d.dtDtEvA, "decision-theory demo ready", 18_000);
  },
  async run(ctx) {
    const picnic = ctx.role("button", /^Picnic$/i);
    const commute = ctx.role("button", /^Commute$/i);
    const warranty = ctx.role("button", /^Warranty$/i);
    const pickA = ctx.role("button", /Pick path A/i);
    const pickB = ctx.role("button", /Pick path B/i);
    const reset = ctx.role("button", /^Reset$/i);
    const slider = ctx.page.locator('.dt-theory-prob input[type="range"]');

    await ctx.tap(picnic);
    await ctx.waitData(
      (d) => d.dtDtScenario === "picnic" && d.dtDtLayoutOk === "1",
      "picnic scenario layout ok"
    );

    await slider.fill("55");
    await ctx.waitData((d) => d.dtDtProb === "55", "probability 55");

    await ctx.tap(pickA);
    await ctx.waitData(
      (d) => d.dtDtInFlight === "0" && d.dtDtChoice === "a" && d.dtDtLayoutOk === "1",
      "pick A settled layout ok"
    );
    await ctx.expectStatusClause({
      selector: ".dt-theory-status",
      strip: /path A scores \d+.*path B scores \d+|chance of \w+ \d+%/gi,
      match: /stronger on paper|tie at expected value|favored the other/i,
      what: "path A outcome vs EV",
    });

    await ctx.tap(commute);
    await ctx.waitData(
      (d) => d.dtDtScenario === "commute" && d.dtDtChoice === "none" && d.dtDtLayoutOk === "1",
      "commute reset layout ok"
    );

    await ctx.tap(pickB);
    await ctx.waitData(
      (d) => d.dtDtChoice === "b" && d.dtDtInFlight === "0" && d.dtDtLayoutOk === "1",
      "pick B settled layout ok"
    );

    await ctx.tap(warranty);
    await ctx.waitData(
      (d) => d.dtDtScenario === "warranty" && d.dtDtLayoutOk === "1",
      "warranty scenario layout ok"
    );

    await ctx.tap(reset);
    await ctx.waitData(
      (d) =>
        d.dtDtChoice === "none" &&
        d.dtDtScenario === "warranty" &&
        d.dtDtProb === String(22) &&
        d.dtDtLayoutOk === "1",
      "reset idle on warranty default odds"
    );
  },
};