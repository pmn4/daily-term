import { useEffect, useRef } from "react";
import { getCanvasDpr } from "../../lib/canvas-dpr";
import { assetByFile, drawSprite, loadArtPack, spriteBounds, type ArtPack } from "../art-pack";
import { finishOgCardCanvas, OG_SCENE_HEIGHT, OG_SCENE_WIDTH, type OgSubjectBounds } from "../../lib/og-card";

const SLUG = "exposure-bias";

function drawSpotlightCone(ctx: CanvasRenderingContext2D, tipX: number, tipY: number, floorY: number) {
  const span = floorY - tipY;
  ctx.save();
  ctx.globalCompositeOperation = "screen";
  const g = ctx.createRadialGradient(tipX, tipY, 6, tipX, floorY, span * 0.95);
  g.addColorStop(0, "rgba(253,224,71,0.5)");
  g.addColorStop(0.45, "rgba(251,191,36,0.18)");
  g.addColorStop(1, "rgba(251,191,36,0)");
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.moveTo(tipX, tipY);
  ctx.lineTo(tipX - span * 0.38, floorY);
  ctx.lineTo(tipX + span * 0.38, floorY);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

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

      const floorY = h * 0.9;
      const tileX = w * 0.72;
      const tileTop = h * 0.52;
      drawSpotlightCone(ctx, tileX, tileTop - 36, floorY);

      const robot = assetByFile(pack, "robot-og.webp") ?? assetByFile(pack, "robot-point.webp");
      let subject: OgSubjectBounds | null = null;
      if (robot) {
        const scale = (h * 0.46) / robot.img.height;
        const x = w * 0.56;
        drawSprite(ctx, robot.img, robot.meta, x, floorY, scale);
        const b = spriteBounds(robot.img, robot.meta, x, floorY, scale);
        subject = { left: b.left, top: b.top, right: Math.min(b.right, w - 8), bottom: b.bottom };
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