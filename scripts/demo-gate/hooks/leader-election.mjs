/** Demo-gate hook for /t/leader-election/. Contract: see AGENTS.md "Demo gate". */

export function invariant({ status, data }) {
  if (data.dtLeTerm === undefined) return null;
  const inflight = Number(data.dtLeInFlight ?? "0");
  const flight = data.dtLeFlight ?? "none";
  if (!status.includes(`Leaders ${data.dtLeLeaders}`)) return `status lacks Leaders ${data.dtLeLeaders}`;
  if (!status.includes(`Term ${data.dtLeTerm}`)) return `status lacks Term ${data.dtLeTerm}`;
  if (!status.includes(`OK ${data.dtLeOk}`)) return `status lacks OK ${data.dtLeOk}`;
  if (!status.includes(`Conflicts ${data.dtLeConflicts}`)) return `status lacks Conflicts ${data.dtLeConflicts}`;
  if (inflight > 0) {
    if (flight === "ballots" && !status.includes("Ballots in flight")) return "status lacks ballots in flight";
    if (flight === "write" && !status.includes("Write in flight")) return "status lacks write in flight";
    if (status.includes("Last:")) return "last clause shown while animation still in flight";
  } else if (status.includes(" in flight")) {
    return "stale in-flight text after settle";
  }
  const leaders = Number(data.dtLeLeaders ?? "0");
  const conflicts = Number(data.dtLeConflicts ?? "0");
  if (leaders > 1 && conflicts > 0 && inflight === 0 && !status.includes("split brain")) {
    return "split-brain write should name split brain in status";
  }
  if (Number(data.dtLeOk ?? "0") > 0 && inflight === 0 && leaders === 1 && !status.includes("Last:")) {
    return "settled successful write missing Last clause";
  }
  const fill = Number(data.dtLeCanvasFill ?? "0");
  if (fill > 0 && fill < 0.85) return `canvas fill ratio ${fill} below 0.85`;
  return null;
}

const COUNTERS = /Leaders \d+ · Term \d+ · OK \d+ · Conflicts \d+/g;

export default {
  invariant,
  gated: [".le-status"],
  async ready(ctx) {
    await ctx.waitData((d) => d.dtLeTerm === "1", "cluster ready", 18_000);
    await ctx.waitData(
      (d) => Number(d.dtLeCanvasFill ?? "0") > 0.88,
      "canvas filled container",
      18_000
    );
    await ctx.page.waitForTimeout(2200);
    const fill1 = await ctx.page.evaluate(() =>
      Number(document.querySelector("#dt-demo canvas")?.dataset.dtLeCanvasFill ?? "0")
    );
    if (fill1 < 0.88) throw new Error(`canvas did not fill container after settle (fill=${fill1})`);
    const original = ctx.page.viewportSize();
    await ctx.page.setViewportSize({ width: 360, height: 844 });
    await ctx.page.waitForTimeout(450);
    const fill2 = await ctx.page.evaluate(() =>
      Number(document.querySelector("#dt-demo canvas")?.dataset.dtLeCanvasFill ?? "0")
    );
    if (fill2 < 0.88) throw new Error(`canvas did not fill after resize (fill=${fill2})`);
    if (original) {
      await ctx.page.setViewportSize(original);
      await ctx.page.waitForTimeout(450);
    }
  },
  async run(ctx) {
    const chaos = ctx.role("radio", /^Chaos$/i);
    const election = ctx.role("radio", /^Election$/i);
    const promote = ctx.role("button", /Self-promote all replicas/i);
    const runVote = ctx.role("button", /Run election/i);
    const crash = ctx.role("button", /Crash current leader/i);
    const write = ctx.role("button", /Client write/i);
    const reset = ctx.role("button", /Reset cluster/i);
    const settled = () => ctx.waitData((d) => d.dtLeInFlight === "0", "animation settled");

    await ctx.tap(chaos);
    await ctx.tap(promote);
    await ctx.waitData((d) => Number(d.dtLeLeaders) >= 3, "three self-appointed leaders");
    await ctx.tap(write);
    await settled();
    await ctx.expectStatusClause({
      selector: ".le-status",
      strip: COUNTERS,
      match: /split brain/i,
      what: "the split-brain write",
    });

    await ctx.tap(election);
    await ctx.waitData((d) => d.dtLeLeaders === "0" && d.dtLeConflicts === "0", "mode switch reset");
    await ctx.tap(runVote);
    await settled();
    await ctx.waitData((d) => d.dtLeLeaders === "1", "single elected leader");
    await ctx.tap(write);
    await settled();
    await ctx.expectStatusClause({
      selector: ".le-status",
      strip: COUNTERS,
      match: /committed|leader/i,
      what: "the committed write",
    });

    await ctx.tap(crash);
    await ctx.waitData((d) => d.dtLeLeaders === "0", "leader crashed");
    await ctx.tap(runVote);
    await settled();
    await ctx.expectStatusClause({
      selector: ".le-status",
      strip: COUNTERS,
      match: /failover|majority elected/i,
      what: "failover after crash",
    });

    await ctx.tap(reset);
    await ctx.waitData((d) => d.dtLeOk === "0" && d.dtLeLeaders === "0", "cluster reset");
  },
};