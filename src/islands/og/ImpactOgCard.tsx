import { useEffect, useRef } from "react";
import { assetByFile, drawSprite, loadArtPack, spriteBounds, type ArtPack, type SpriteBounds } from "../art-pack";
import { finishOgCardCanvas, OG_SCENE_HEIGHT, OG_SCENE_WIDTH, type OgSubjectBounds } from "../../lib/og-card";

const SLUG = "impact-frame";
const IMPACT = 14;
const MARGIN = 22;

function drawBg(ctx: CanvasRenderingContext2D, pack: ArtPack, w: number, h: number): number {
  const bg = assetByFile(pack, "bg-1-inkwash-flash.webp") ?? assetByFile(pack, "bg-1-inkwash.webp");
  if (!bg) return h * 0.84;
  const scale = Math.max(w / bg.img.width, h / bg.img.height) * 1.02;
  const dw = bg.img.width * scale;
  const dh = bg.img.height * scale;
  const footY = h - dh * 0.17;
  ctx.drawImage(bg.img, (w - dw) / 2, h - dh, dw, dh);
  return footY;
}

function radialBurst(ctx: CanvasRenderingContext2D, cx: number, cy: number, h: number) {
  const g = ctx.createRadialGradient(cx, cy, h * 0.02, cx, cy, h * 0.62);
  g.addColorStop(0, "rgba(255,248,230,0.75)");
  g.addColorStop(0.22, "rgba(255,220,160,0.35)");
  g.addColorStop(0.5, "rgba(220,80,60,0.12)");
  g.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, OG_SCENE_WIDTH, OG_SCENE_HEIGHT);
}

function drawSpeedLines(ctx: CanvasRenderingContext2D, pack: ArtPack, w: number, h: number, alpha: number) {
  const fx = assetByFile(pack, "fx-speedlines.webp");
  if (!fx) return;
  ctx.save();
  ctx.globalAlpha = alpha;
  const scale = Math.max(w / fx.img.width, h / fx.img.height) * 1.05;
  const dw = fx.img.width * scale;
  const dh = fx.img.height * scale;
  ctx.translate(w * 0.08, 0);
  ctx.drawImage(fx.img, (w - dw) / 2 - w * 0.04, (h - dh) / 2, dw, dh);
  ctx.restore();
}

function scarfAccent(ctx: CanvasRenderingContext2D, cx: number, cy: number, h: number) {
  const g = ctx.createRadialGradient(cx - h * 0.06, cy, 4, cx, cy, h * 0.22);
  g.addColorStop(0, "rgba(239,68,68,0.55)");
  g.addColorStop(0.45, "rgba(220,38,38,0.18)");
  g.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.ellipse(cx, cy, h * 0.2, h * 0.14, -0.2, 0, Math.PI * 2);
  ctx.fill();
}

function drawRonin(
  ctx: CanvasRenderingContext2D,
  pack: ArtPack,
  w: number,
  h: number,
  footY: number,
  scaleMul: number
): SpriteBounds | null {
  const spr = assetByFile(pack, "ronin-strike-impact.webp") ?? assetByFile(pack, "ronin-strike.webp");
  const idle = assetByFile(pack, "ronin-idle.webp");
  if (!spr) return null;

  let baseScale = idle ? (w * 0.55) / idle.img.width : w * 0.0022;
  let sprScale = baseScale * scaleMul;
  const footX = w * 0.36;
  const rotation = 0.14;
  const squashX = 1.12;
  const squashY = 0.88;
  const footShiftY = -0.006;

  for (let i = 0; i < 14; i++) {
    const b = spriteBounds(spr.img, spr.meta, footX, footY + h * footShiftY, sprScale, {
      rotation,
      squashX,
      squashY,
    });
    const fits =
      b.left >= MARGIN &&
      b.top >= MARGIN &&
      b.right <= w - MARGIN &&
      b.bottom <= OG_SCENE_HEIGHT - MARGIN;
    if (fits) break;
    sprScale *= 0.96;
  }

  drawSprite(ctx, spr.img, spr.meta, footX, footY + h * footShiftY, sprScale, {
    rotation,
    squashX,
    squashY,
  });
  return spriteBounds(spr.img, spr.meta, footX, footY + h * footShiftY, sprScale, {
    rotation,
    squashX,
    squashY,
  });
}

export default function ImpactOgCard() {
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

      const footY = drawBg(ctx, pack, w, h);
      const burstX = w * 0.52;
      const burstY = h * 0.42;
      radialBurst(ctx, burstX, burstY, h);
      drawSpeedLines(ctx, pack, w, h, 0.88);
      scarfAccent(ctx, w * 0.46, h * 0.38, h);

      const bounds = drawRonin(ctx, pack, w, h, footY, 1.02);
      if (bounds) {
        ctx.fillStyle = "rgba(255,255,255,0.14)";
        ctx.fillRect(0, 0, w, h);
        const edge = ctx.createRadialGradient(burstX, burstY, h * 0.08, burstX, burstY, h * 0.75);
        edge.addColorStop(0, "rgba(255,255,255,0.28)");
        edge.addColorStop(1, "rgba(255,255,255,0)");
        ctx.fillStyle = edge;
        ctx.fillRect(0, 0, w, h);
      }

      const subject: OgSubjectBounds | null = bounds
        ? { left: bounds.left, top: bounds.top, right: bounds.right, bottom: bounds.bottom }
        : null;
      finishOgCardCanvas(c, subject, w, h);
      c.dataset.dtImpactFrame = String(IMPACT);
    };

    loadArtPack(SLUG).then((pack) => {
      if (!cancelled && pack.ready) paint(pack);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  return <canvas ref={canvasRef} className="og-card-canvas" width={OG_SCENE_WIDTH} height={OG_SCENE_HEIGHT} aria-hidden="true" />;
}