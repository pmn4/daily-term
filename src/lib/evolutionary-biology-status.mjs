/** Status text for evolutionary-biology demo — shared by island and demo-gate invariants. */

/** @typedef {"seeds" | "berries"} EvoHabitat */

/**
 * @param {object} p
 * @param {number} p.gen
 * @param {number} p.pop
 * @param {number} p.longPct
 * @param {EvoHabitat} p.habitat
 * @param {boolean} p.inFlight
 * @param {string} p.lastEvent
 */
export function deriveEvoStatus({ gen, pop, longPct, habitat, inFlight, lastEvent }) {
  const food =
    habitat === "seeds" ? "Hard seeds favor long beaks" : "Soft berries favor short beaks";
  const phase = inFlight ? "Running generation…" : lastEvent ? `Last: ${lastEvent}` : "Tap Run generation";
  return `Gen ${gen} · Pop ${pop} · Long ${longPct}% · ${food} · ${phase}`;
}