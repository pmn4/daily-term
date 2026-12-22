import { useEffect, useRef } from "react";
import { assetByFile, loadArtPack, type ArtPack } from "../art-pack";
import { finishOgCardCanvas, OG_SCENE_HEIGHT, OG_SCENE_WIDTH, type OgSubjectBounds } from "../../lib/og-card";

const SLUG = "jakobs-law";

function paintScene(ctx: CanvasRenderingContext2D, pack: ArtPack, ww: number, hh: number) {
  const hero = assetByFile(pack, "og-hero.webp");
  if (hero) {
    const sw = hero.img.width;
    const sh = hero.img.height;
    const cropX = sw * 0.36;
    ctx.drawImage(hero.img, cropX, 0, sw - cropX, sh, 0, 0, ww, hh);
    const subject: OgSubjectBounds = { left: ww * 0.06, top: hh * 0.1, right: ww * 0.97, bottom: hh * 0.93 };
    return subject;
  }
  return { left: ww * 0.2, top: hh * 0.15, right: ww * 0.95, bottom: hh * 0.9 };
}

export default function JakobsLawOgCard() {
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
      const dpr = Math.min(devicePixelRatio || 1, 2);
      c.width = Math.round(w * dpr);
      c.height = Math.round(h * dpr);
      c.style.width = `${w}px`;
      c.style.height = `${h}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      const subject = paintScene(ctx, pack, w, h);
      finishOgCardCanvas(c, subject, w, h);
    };

    loadArtPack(SLUG, { includeOg: true }).then((pack) => {
      if (!cancelled && pack.ready) paint(pack);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      className="og-card-canvas"
      width={OG_SCENE_WIDTH}
      height={OG_SCENE_HEIGHT}
      aria-hidden="true"
    />
  );
}