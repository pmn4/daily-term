/** Demo-gate hook for /t/phantom-read/. Contract: see AGENTS.md "Demo gate". */

const ORDER = ["idle", "a-open", "a-count-1", "b-insert", "a-count-2", "done"];
/** Status must name the isolation level and step the stage is on, and the counts the stage shows (runs in the page: keep self-contained). */
export function invariant({ status, data }) {
  if (data.dtPrStep === undefined || !status) return null;
  const iso = { "read-committed": "READ COMMITTED", "repeatable-read": "REPEATABLE READ", serializable: "SERIALIZABLE" }[data.dtPrIsolation];
  const step = data.dtPrStep;
  const c1 = data.dtPrCount1;
  const c2 = data.dtPrCount2;
  if (iso && !status.startsWith(iso)) return `stage isolation is ${iso} but status does not start with it`;
  if (step === "done") {
    if (!/— done:/.test(status)) return "stage is done but status does not say done";
    if (data.dtPrPhantom === "1") return status.includes(`phantom ${c1}→${c2}`) ? null : `stage shows a phantom ${c1}→${c2} but status does not name it`;
    if (data.dtPrIsolation === "serializable" && data.dtPrBlocked === "1") {
      return /block|abort|held back|prevent/i.test(status) ? null : "stage blocked Tx B but status does not say so";
    }
  } else if (/— done:/.test(status)) {
    return `status says done but stage is on ${step}`;
  }
  if (step === "a-count-1" && c1 && !status.includes(`COUNT → ${c1} `)) return `stage first COUNT is ${c1} but status disagrees`;
  if (step === "a-count-2" && c2) {
    if (!status.includes(`second COUNT → ${c2}`)) return `stage second COUNT is ${c2} but status disagrees`;
    if (data.dtPrPhantom === "1" && !/phantom/.test(status)) return "stage shows a phantom but status does not name it";
  }
  if ((step === "idle" || step === "a-open") && c2) return `stage has no second COUNT yet at ${step}`;
  return null;
}

export default {
  invariant,
  gated: [".pr-status"],
  async ready(ctx) {
    await ctx.waitData((d) => d.dtPrStep === "idle", "phantom-read demo ready", 18_000);
    await ctx.waitData((d) => !!d.dtPrStatus, "status painted", 18_000);
  },
  async run(ctx) {
    const stepBtn = ctx.role("button", /Step scenario/i);
    const runBtn = ctx.role("button", /Run full scenario/i);
    const reset = ctx.role("button", /^Reset$/i);
    const idx = async () => ORDER.indexOf((await ctx.data()).dtPrStep);
    const level = (re) => ctx.tap(ctx.role("radio", re));
    const doneWith = (iso) => ctx.waitData(new Function("d", `return d.dtPrStep === "done" && d.dtPrIsolation === "${iso}"`), `${iso} done`);

    // Step scenario advances exactly one step per tap.
    await level(/READ COMMITTED/i);
    for (let i = 1; i <= 5; i++) {
      const before = await idx();
      await ctx.tap(stepBtn);
      await ctx.page.waitForTimeout(150);
      const after = await idx();
      ctx.expect(after === before + 1, `Step scenario tap ${i} moved ${ORDER[before]} -> ${ORDER[after]}, expected exactly +1`);
    }
    let d = await ctx.data();
    ctx.expect(d.dtPrPhantom === "1" && d.dtPrCount1 === "3" && d.dtPrCount2 === "4", `READ COMMITTED should phantom 3→4 (got phantom=${d.dtPrPhantom} ${d.dtPrCount1}→${d.dtPrCount2})`);
    await ctx.expectStatusClause({ selector: ".pr-status", strip: /x^/, match: /phantom 3→4/, what: "the phantom 3→4" });
    await ctx.tap(stepBtn);
    ctx.expect((await idx()) === 5, "Step scenario after done must stay on done");

    await ctx.tap(reset);
    await ctx.waitData((s) => s.dtPrStep === "idle", "idle after reset");

    // Run full scenario plays to done by itself. A second tap restarts it (by design), so afterwards
    // it must never skip or rewind a step, and it must still reach done.
    let prev = -1;
    let rewinds = "";
    await level(/REPEATABLE READ/i);
    await ctx.tap(runBtn);
    await ctx.page.waitForTimeout(900);
    await ctx.tap(runBtn);
    const t0 = Date.now();
    while (Date.now() - t0 < 8000) {
      const i = await idx();
      if (prev >= 0 && i < prev) rewinds = `${ORDER[prev]} -> ${ORDER[i]}`;
      if (prev >= 0 && i > prev + 1) rewinds = `skipped a step ${ORDER[prev]} -> ${ORDER[i]}`;
      prev = i;
      if (i === 5) break;
      await ctx.page.waitForTimeout(100);
    }
    ctx.expect(!rewinds, `Run full scenario did not advance one step at a time (${rewinds})`);
    await doneWith("repeatable-read");
    d = await ctx.data();
    ctx.expect(d.dtPrPhantom === "1", "ANSI REPEATABLE READ should still phantom in the demo");
    await ctx.expectStatusClause({ selector: ".pr-status", strip: /x^/, match: /phantom 3→4/, what: "the phantom 3→4" });

    // Reset mid-run must return to idle and stay there (no stale timer advancing the scenario).
    await level(/READ COMMITTED/i);
    await ctx.tap(runBtn);
    await ctx.page.waitForTimeout(1100);
    await ctx.tap(reset);
    await ctx.page.waitForTimeout(3600);
    d = await ctx.data();
    ctx.expect(d.dtPrStep === "idle" && !d.dtPrCount2, `Reset mid-run should stay idle with no COUNT2 (got ${d.dtPrStep}, count2=${d.dtPrCount2})`);

    // SERIALIZABLE blocks Tx B: no phantom, status names the block.
    await level(/SERIALIZABLE/i);
    await ctx.tap(runBtn);
    await doneWith("serializable");
    d = await ctx.data();
    ctx.expect(d.dtPrBlocked === "1" && d.dtPrFilled === "3" && d.dtPrPhantom === "0", `SERIALIZABLE should block the insert (blocked=${d.dtPrBlocked}, filled=${d.dtPrFilled}, phantom=${d.dtPrPhantom})`);
    await ctx.expectStatusClause({ selector: ".pr-status", strip: /x^/, match: /block|abort|held back/i, what: "the blocked insert" });
    await ctx.tap(reset);
  },
};
