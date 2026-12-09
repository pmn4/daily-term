/** Deterministic demo frames for Playwright OG capture (`?og=1`). */
export function isOgCaptureMode(): boolean {
  if (typeof window === "undefined") return false;
  return new URLSearchParams(window.location.search).get("og") === "1";
}

export function markOgReady(el: HTMLElement | null | undefined) {
  if (!el || !isOgCaptureMode()) return;
  el.dataset.dtOgReady = "1";
}