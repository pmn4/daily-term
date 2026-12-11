/** One shared DPR cap for canvas resize, transform, paint, clear, and hit-testing. */
export const CANVAS_DPR_CAP = 2;

export function getCanvasDpr(): number {
  if (typeof window === "undefined") return 1;
  return Math.min(window.devicePixelRatio || 1, CANVAS_DPR_CAP);
}