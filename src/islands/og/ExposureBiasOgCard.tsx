import { useEffect, useRef } from "react";
import { getCanvasDpr } from "../../lib/canvas-dpr";
import { assetByFile, loadArtPack, type ArtPack } from "../art-pack";
import { finishOgCardCanvas, OG_SCENE_HEIGHT, OG_SCENE_WIDTH, type OgSubjectBounds } from "../../lib/og-card";

const SLUG = "exposure-bias";

function drawBackdrop(ctx: CanvasRenderingContext2D, pack: ArtPack, ww: number, hh: number) {
  const hero = assetByFile(pack, "og-hero.webp");
  if (hero) {
    const scale = Math.max(ww / hero.img.width, hh / hero.img.height);
    const dw = hero.img.width * scale;
    const dh = hero.img.height * scale;
    ctx.drawImage(hero.img, ww - dw, (hh - dh) / 2, dw, dh);
    return;
  }
  const g = ctx.createLinearGradient(0, 0, ww, hh);
  g.addColorStop(0, "#0f172a");
  g.addColorStop(1, "#312e81");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, ww, hh);
}

export default function ExposureBiasOgCard() {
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

      const subject: OgSubjectBounds = {
        left: w * 0.2,
        top: h * 0.14,
        right: w - 12,
        bottom: h - 12,
      };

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