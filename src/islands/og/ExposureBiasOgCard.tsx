import { useEffect, useRef } from "react";
import { getCanvasDpr } from "../../lib/canvas-dpr";
import { assetByFile, drawSprite, loadArtPack, spriteBounds, type ArtPack } from "../art-pack";
import { finishOgCardCanvas, OG_SCENE_HEIGHT, OG_SCENE_WIDTH, type OgSubjectBounds } from "../../lib/og-card";

const SLUG = "exposure-bias";

/** Soft golden cone — drawn in code so CI never flips the keyed spotlight sprite. */
function drawSpotlightCone(ctx: CanvasRenderingContext2D, tipX: number, tipY: number, floorY: number) {
  const w = floorY - tipY;
  ctx.save();
  ctx.globalCompositeOperation = "screen";
  const g = ctx.createRadialGradient(tipX, tipY, 6, tipX, floorY, w * 0.95);
  g.addColorStop(0, "rgba(253,224,71,0.55)");
  g.addColorStop(0.45, "rgba(251,191,36,0.22)");
  g.addColorStop(1, "rgba(251,191,36,0)");
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.moveTo(tipX, tipY);
  ctx.lineTo(tipX - w * 0.38, floorY);
  ctx.lineTo(tipX + w * 0.38, floorY);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function drawRacks(ctx: CanvasRenderingContext2D, ww: number, hh: number) {
  const baseY = hh * 0.78;
  for (let i = 0; i < 5; i++) {
    const x = ww * 0.42 + i * 38;
    ctx.fillStyle = "rgba(51,65,85,0.85)";
    ctx.fillRect(x, baseY - 70, 28, 70);
    ctx.fillStyle = "rgba(167,139,250,0.5)";
    ctx.fillRect(x + 4, baseY - 62, 20, 10);
  }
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

      const g = ctx.createLinearGradient(0, 0, w, h);
      g.addColorStop(0, "#0f172a");
      g.addColorStop(0.55, "#1e1b4b");
      g.addColorStop(1, "#312e81");
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);

      drawRacks(ctx, w, h);

      const floorY = h * 0.9;
      const tileX = w * 0.68;
      const tileY = h * 0.52;
      drawSpotlightCone(ctx, tileX, h * 0.12, floorY);

      ctx.fillStyle = "rgba(167,139,250,0.45)";
      ctx.strokeStyle = "rgba(253,224,71,0.85)";
      ctx.lineWidth = 2;
      ctx.fillRect(tileX - 36, tileY - 28, 72, 56);
      ctx.strokeRect(tileX - 36, tileY - 28, 72, 56);

      const robot = assetByFile(pack, "robot-worried.webp") ?? assetByFile(pack, "robot-point.webp");
      let subject: OgSubjectBounds | null = null;
      if (robot) {
        const scale = (h * 0.5) / robot.img.height;
        const x = w * 0.56;
        drawSprite(ctx, robot.img, robot.meta, x, floorY, scale);
        const b = spriteBounds(robot.img, robot.meta, x, floorY, scale);
        subject = { left: b.left, top: b.top, right: Math.min(b.right, w - 4), bottom: b.bottom };
      }

      finishOgCardCanvas(c, subject, w, h);
    };

    loadArtPack(SLUG, { includeOg: false })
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