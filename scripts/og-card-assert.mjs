/** Shared Playwright assertions for /t/<slug>/og-card/ capture pages. */
export const OG_CARD_WIDTH = 1200;
export const OG_TEXT_FRAC = 0.4;
export const OG_FONT_FAMILY = "Inter";

export async function assertOgCardPage(page) {
  return page.evaluate(
    ({ cardW, textFrac, fontFamily }) => {
      const root = document.getElementById("og-card-root");
      if (!root) return { ok: false, reason: "missing #og-card-root" };
      if (root.dataset.dtOgReady !== "1") {
        return { ok: false, reason: "card not ready (fonts/scene)" };
      }
      if (root.dataset.dtOgFontCheck !== "1") {
        return { ok: false, reason: `fonts.check failed for ${fontFamily}` };
      }

      const title = root.querySelector(".og-card__title");
      const sub = root.querySelector(".og-card__sub");
      if (!title || !sub) return { ok: false, reason: "missing title/sub copy" };

      const titleFamily = getComputedStyle(title).fontFamily;
      const subFamily = getComputedStyle(sub).fontFamily;
      if (!titleFamily.toLowerCase().includes(fontFamily.toLowerCase())) {
        return { ok: false, reason: `title font is ${titleFamily} (want ${fontFamily})` };
      }
      if (!subFamily.toLowerCase().includes(fontFamily.toLowerCase())) {
        return { ok: false, reason: `subtitle font is ${subFamily}` };
      }
      if (/times new roman/i.test(titleFamily) && !/inter/i.test(titleFamily)) {
        return { ok: false, reason: "title resolved to Times/serif" };
      }
      const titleSize = parseFloat(getComputedStyle(title).fontSize) || 48;
      if (!document.fonts.check(`900 ${titleSize}px ${fontFamily}`)) {
        return { ok: false, reason: `document.fonts.check(900 ${titleSize}px ${fontFamily}) false` };
      }
      const panel = root.querySelector(".og-card__copy");
      const panelW = panel?.clientWidth ?? 0;
      if (title.scrollWidth > panelW + 4 || title.scrollHeight > parseFloat(getComputedStyle(title).fontSize) * 1.15) {
        return { ok: false, reason: "title wraps or overflows copy panel" };
      }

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
      if (!canvas || canvas.dataset.dtOgSceneReady !== "1") {
        return { ok: false, reason: "scene canvas not ready" };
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
      const pad = 12;
      const inRight =
        gl >= panelRight + pad && gr <= cardW - pad && gt >= pad && gb <= 630 - pad;
      if (!inRight) {
        return {
          ok: false,
          reason: `subject outside right ${Math.round((1 - textFrac) * 100)}% (box ${gl.toFixed(0)},${gt.toFixed(0)}-${gr.toFixed(0)},${gb.toFixed(0)})`,
        };
      }

      return { ok: true, titleSize };
    },
    { cardW: OG_CARD_WIDTH, textFrac: OG_TEXT_FRAC, fontFamily: OG_FONT_FAMILY }
  );
}