import { useEffect } from "react";
import { OG_FONT_FAMILY } from "../../lib/og-font";

function fitTitleOneLine() {
  const title = document.querySelector<HTMLElement>(".og-card__title");
  const panel = document.querySelector<HTMLElement>(".og-card__copy");
  if (!title || !panel) return;
  title.style.whiteSpace = "nowrap";
  title.style.lineHeight = "1";
  let sizePx = 76;
  const maxW = panel.clientWidth - 8;
  title.style.fontSize = `${sizePx}px`;
  while (sizePx > 30 && title.scrollWidth > maxW) {
    sizePx -= 1;
    title.style.fontSize = `${sizePx}px`;
  }
}

async function waitForSceneCanvas() {
  for (let i = 0; i < 240; i++) {
  const canvas = document.querySelector<HTMLCanvasElement>(".og-card__scene canvas");
    if (canvas?.dataset.dtOgSceneReady === "1") return canvas;
    await new Promise((r) => requestAnimationFrame(r));
  }
  return null;
}

export default function OgCardReady() {
  useEffect(() => {
    let cancelled = false;

    (async () => {
      await document.fonts.ready;
      if (cancelled) return;
      await new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));
      fitTitleOneLine();
      await new Promise<void>((r) => requestAnimationFrame(() => r()));
      fitTitleOneLine();
      await document.fonts.ready;
      const canvas = await waitForSceneCanvas();
      if (cancelled || !canvas) return;

      const root = document.getElementById("og-card-root");
      const title = document.querySelector<HTMLElement>(".og-card__title");
      const sub = document.querySelector<HTMLElement>(".og-card__sub");
      if (!root || !title || !sub) return;

      const titleFamily = getComputedStyle(title).fontFamily;
      const subFamily = getComputedStyle(sub).fontFamily;
      const titleSize = parseFloat(getComputedStyle(title).fontSize) || 48;
      const fontOk =
        titleFamily.toLowerCase().includes(OG_FONT_FAMILY.toLowerCase()) &&
        subFamily.toLowerCase().includes(OG_FONT_FAMILY.toLowerCase()) &&
        document.fonts.check(`900 ${titleSize}px ${OG_FONT_FAMILY}`);
      root.dataset.dtOgFontFamily = titleFamily;
      root.dataset.dtOgFontCheck = fontOk ? "1" : "0";
      root.dataset.dtOgSubFontFamily = subFamily;
      if (!fontOk) return;
      root.dataset.dtOgReady = "1";
    })();

    return () => {
      cancelled = true;
    };
  }, []);

  return null;
}