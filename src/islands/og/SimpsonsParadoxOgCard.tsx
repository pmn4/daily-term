import { useEffect, useRef } from "react";
import { getCanvasDpr } from "../../lib/canvas-dpr";
import { assetByFile, drawSprite, loadArtPack, spriteBounds, type ArtPack } from "../art-pack";
import { finishOgCardCanvas, OG_SCENE_HEIGHT, OG_SCENE_WIDTH, unionOgBounds, type OgSubjectBounds } from "../../lib/og-card";

const SLUG = "simpsons-paradox";

function drawBackdrop(ctx: CanvasRenderingContext2D, pack: ArtPack, ww: number, hh: number) {
  const hero = assetByFile(pack, "og-hero.webp");
  if (hero) {
    const scale = Math.max(ww / hero.img.width, hh / hero.img.height);
    const dw = hero.img.width * scale;
    const dh = hero.img.height * scale;
    ctx.drawImage(hero.img, (ww - dw) * 0.55, (hh - dh) / 2, dw, dh);
    return;
  }
  const bg = assetByFile(pack, "bg-1-office.webp");
  if (!bg) return;
  const scale = Math.max(ww / bg.img.width, hh / bg.img.height) * 1.08;
  const dw = bg.img.width * scale;
  const dh = bg.img.height * scale;
  ctx.drawImage(bg.img, (ww - dw) / 2, hh - dh, dw, dh);
}

export default function SimpsonsParadoxOgCard() {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const c = canvasRef.current;
    if (!c) return;
    const ctx = c.getContext("2d");
    if (!ctx) return;
    let cancelled = false;

    const paint = (pack: ArtPack) => {
      const w = OG_SCENE_WIDTH;
      const h = OG_SCENE_HEIGHT;
      const dpr = getCanvasDpr();
      c.width = Math.round(w * dpr);
      c.height = Math.round(h * dpr);
      c.style.width = `${w}px`;
      c.style.height = `${h}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);

      drawBackdrop(ctx, pack, w, h);
      const floorY = h * 0.9;
      const spr = assetByFile(pack, "analyst-paradox.webp") ?? assetByFile(pack, "analyst-idle.webp");
      let subject: OgSubjectBounds | null = null;
      if (spr) {
        const scale = (h * 0.5) / spr.img.height;
        const x = w * 0.58;
        drawSprite(ctx, spr.img, spr.meta, x, floorY, scale);
        const b = spriteBounds(spr.img, spr.meta, x, floorY, scale);
        subject = { left: b.left, top: b.top, right: b.right, bottom: b.bottom };
      }
      const warn = assetByFile(pack, "fx-warn.webp");
      if (warn) {
        const scale = (h * 0.14) / warn.img.height;
        const fxX = w * 0.72;
        const fxY = h * 0.32;
        drawSprite(ctx, warn.img, warn.meta, fxX, fxY, scale);
        const fb = spriteBounds(warn.img, warn.meta, fxX, fxY, scale);
        const fxBox: OgSubjectBounds = { left: fb.left, top: fb.top, right: fb.right, bottom: fb.bottom };
        subject = subject ? unionOgBounds(subject, fxBox) : fxBox;
      }
      finishOgCardCanvas(c, subject, w, h);
    };

    loadArtPack(SLUG, { includeOg: true })
      .then((pack) => {
        if (!cancelled) paint(pack);
      })
      .catch(() => finishOgCardCanvas(c, null, OG_SCENE_WIDTH, OG_SCENE_HEIGHT));
    return () => {
      cancelled = true;
    };
  }, []);

  return <canvas ref={canvasRef} className="og-scene-canvas" aria-hidden="true" />;
}