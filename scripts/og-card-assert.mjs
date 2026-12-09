/** Shared Playwright assertions for /t/<slug>/og-card/ capture pages. */
export const OG_CARD_WIDTH = 1200;
export const OG_TEXT_FRAC = 0.4;

export async function assertOgCardPage(page) {
  return page.evaluate(
    ({ cardW, textFrac }) => {
      const root = document.getElementById("og-card-root");
      if (!root) return { ok: false, reason: "missing #og-card-root" };

      const forbidden = [];
      for (const el of root.querySelectorAll("*")) {
        if (el.matches("button,[role='button']")) forbidden.push("button");
        const cls = el.className?.toString?.() ?? "";
        if (/hud|toast/i.test(cls)) forbidden.push(cls || "hud/toast class");
      }
      if (forbidden.length) {
        return { ok: false, reason: `forbidden DOM: ${[...new Set(forbidden)].join(", ")}` };
      }

      const canvas = root.querySelector(".og-card__scene canvas");
      if (!canvas || canvas.dataset.dtOgReady !== "1") {
        return { ok: false, reason: "canvas not ready" };
      }
      if (canvas.dataset.dtOgSubjectOk !== "1") {
        return { ok: false, reason: "subject out of scene frame" };
      }

      const cRect = canvas.getBoundingClientRect();
      const sl = Number(canvas.dataset.dtOgSubjectLeft);
      const st = Number(canvas.dataset.dtOgSubjectTop);
      const sr = Number(canvas.dataset.dtOgSubjectRight);
      const sb = Number(canvas.dataset.dtOgSubjectBottom);
      if (![sl, st, sr, sb].every((n) => Number.isFinite(n))) {
        return { ok: false, reason: "missing subject metrics" };
      }

      const panelRight = cardW * textFrac;
      const gl = cRect.left + sl;
      const gr = cRect.left + sr;
      const gt = cRect.top + st;
      const gb = cRect.top + sb;
      const pad = 10;
      const inRight =
        gl >= panelRight + pad && gr <= cardW - pad && gt >= pad && gb <= 630 - pad;
      if (!inRight) {
        return {
          ok: false,
          reason: `subject outside right ${Math.round((1 - textFrac) * 100)}% (box ${gl.toFixed(0)},${gt.toFixed(0)}-${gr.toFixed(0)},${gb.toFixed(0)})`,
        };
      }

      return { ok: true };
    },
    { cardW: OG_CARD_WIDTH, textFrac: OG_TEXT_FRAC }
  );
}