/** Demo-gate hook for /t/io-amplification/. Contract: see AGENTS.md "Demo gate". */

/** Status counters must match the stage HUD every frame (runs in the page: keep self-contained). */
export function invariant({ status, data }) {
  if (data.dtIaPhase === undefined || !status) return null;
  const logical = data.dtIaLogical;
  const physical = data.dtIaPhysical;
  const target = data.dtIaTarget;
  const mode = data.dtIaMode;
  if (logical && !status.includes(`logical`)) return "status should mention logical I/O";
  if (data.dtIaPhase === "running") {
    if (!status.includes("fan-out") && !status.includes("physical")) return "running status should mention physical fan-out";
    if (physical && target && Number(physical) > Number(target)) return `physical ${physical} ran ahead of target ${target}`;
  }
  if (data.dtIaPhase === "done") {
    if (!/— done:/.test(status)) return "stage is done but status lacks done clause";
    if (physical !== target) return `stage physical ${physical} disagrees with target ${target}`;
    if (mode === "n-plus-one" && Number(target) > Number(logical)) {
      return /amplification|×/i.test(status) ? null : "N+1 done should name amplification";
    }
    if (mode === "batched" && !/index|data page/i.test(status)) return "batched done should name index + data page";
  } else if (/— done:/.test(status)) {
    return `status says done but stage is ${data.dtIaPhase}`;
  }
  if (data.dtIaPhase === "idle" && Number(physical) > 0) return "idle should show physical 0";
  return null;
}

export default {
  invariant,
  gated: [".ia-status"],
  async ready(ctx) {
    await ctx.waitData((d) => d.dtIaPhase === "idle" && d.dtIaMode === "n-plus-one", "io-amp demo ready", 18_000);
    await ctx.waitData((d) => !!d.dtIaStatus, "status painted", 18_000);
  },
  async run(ctx) {
    const doneWith = (mode, physical) =>
      ctx.waitData(new Function("d", `return d.dtIaPhase === "done" && d.dtIaMode === "${mode}" && d.dtIaPhysical === "${physical}"`), `${mode} done @ ${physical}`);

    // N+1 path amplifies 1 → 13.
    await ctx.tapHit("run-query");
    await doneWith("n-plus-one", "13");
    await ctx.expectStatusClause({ selector: ".ia-status", strip: /x^/, match: /amplification|13 physical/i, what: "the 13× style amplification" });

    await ctx.tapHit("reset");
    await ctx.waitData((d) => d.dtIaPhase === "idle" && d.dtIaPhysical === "0", "idle after reset");

    // Switch to batched via canvas tab.
    await ctx.tapHit("tab-batched");
    await ctx.waitData((d) => d.dtIaMode === "batched" && d.dtIaPhase === "idle", "batched mode");
    await ctx.tapHit("run-query");
    await doneWith("batched", "2");
    await ctx.expectStatusClause({ selector: ".ia-status", strip: /x^/, match: /index|data page/i, what: "the batched index+page read" });

    // Back tab must reset counts.
    await ctx.tapHit("tab-n-plus-one");
    await ctx.waitData((d) => d.dtIaMode === "n-plus-one" && d.dtIaPhysical === "0", "mode switch clears physical");
  },
};