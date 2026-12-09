import { useEffect, useRef } from "react";
import {
  assetByFile,
  drawParallaxLayer,
  drawSprite,
  loadArtPack,
  pixelScaleForHeight,
  spriteBounds,
  type ArtPack,
  type SpriteBounds,
} from "../art-pack";
import { finishOgCardCanvas, OG_SCENE_HEIGHT, OG_SCENE_WIDTH, type OgSubjectBounds } from "../../lib/og-card";

const SLUG = "coyote-time";

function drawLedgeTiles(ctx: CanvasRenderingContext2D, pack: ArtPack, lipWorld: number, floorY: number, ledgeScale: number) {
  const ledge = assetByFile(pack, "ledge.webp");
  if (!ledge) return;
  const step = ledge.img.width * ledgeScale * 0.72;
  for (let lip = lipWorld; lip > lipWorld - 4200; lip -= step) {
    drawSprite(ctx, ledge.img, ledge.meta, lip, floorY, ledgeScale);
  }
}

function drawCanyonDrop(ctx: CanvasRenderingContext2D, lipScreen: number, floorY: number, viewW: number, h: number) {
  if (lipScreen >= viewW - 2) return;
  const x0 = Math.max(0, lipScreen - 48);
  const abyss = ctx.createLinearGradient(x0, floorY, viewW, h);
  abyss.addColorStop(0, "rgba(8,10,24,0)");
  abyss.addColorStop(0.12, "rgba(10,14,32,0.45)");
  abyss.addColorStop(0.45, "rgba(8,10,28,0.72)");
  abyss.addColorStop(1, "rgba(2,3,12,0.9)");
  ctx.fillStyle = abyss;
  ctx.fillRect(x0, floorY + 1, viewW - x0 + 4, h - floorY);
  ctx.strokeStyle = "rgba(253,211,77,0.65)";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(lipScreen, floorY);
  ctx.lineTo(lipScreen, floorY + 32);
  ctx.stroke();
}

export default function CoyoteOgCard() {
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

      const body = assetByFile(pack, "coyote-jump.webp");
      const charScale = body ? pixelScaleForHeight(body.img, body.meta, h * 0.54) : h * 0.002;
      const ledge = assetByFile(pack, "ledge.webp");
      const ledgeScale = ledge ? pixelScaleForHeight(ledge.img, ledge.meta, h * 0.34) : 0.4;

      const floorY = h * 0.74;
      const lipWorld = w * 0.5;
      const px = lipWorld + w * 0.07;
      const airY = -h * 0.15;
      const camX = px - w * 0.35;

      const sky = assetByFile(pack, "bg-1-sky.webp");
      const mesas = assetByFile(pack, "bg-2-mesas.webp");
      const foliage = assetByFile(pack, "bg-3-foliage.webp");
      if (sky) drawParallaxLayer(ctx, sky.img, sky.meta, camX * 0.12, w, h, "cover-sky");
      if (mesas) drawParallaxLayer(ctx, mesas.img, mesas.meta, camX * 0.28, w, h, "bottom");
      if (foliage) drawParallaxLayer(ctx, foliage.img, foliage.meta, camX * 0.42, w, h, "bottom");

      const lipScreen = lipWorld - camX;
      ctx.save();
      ctx.translate(-camX, 0);
      drawLedgeTiles(ctx, pack, lipWorld, floorY, ledgeScale);
      ctx.restore();

      drawCanyonDrop(ctx, lipScreen, floorY, w, h);

      let subject: OgSubjectBounds | null = null;
      ctx.save();
      ctx.translate(-camX, 0);

      const ghost = assetByFile(pack, "coyote-fall-ghost.webp");
      if (ghost) {
        drawSprite(ctx, ghost.img, ghost.meta, lipWorld - 18, floorY, charScale, { alpha: 0.44 });
      }

      ctx.strokeStyle = "rgba(56,189,248,0.55)";
      ctx.lineWidth = 3;
      ctx.beginPath();
      const footScreenX = px - camX;
      ctx.arc(footScreenX - 8, floorY - 10, 42, Math.PI * 1.05, Math.PI * 1.95);
      ctx.stroke();

      if (body) {
        drawSprite(ctx, body.img, body.meta, px, floorY + airY, charScale, { squashY: 1.05 });
        const footY = floorY + airY;
        const b = spriteBounds(body.img, body.meta, footScreenX, footY, charScale, { squashY: 1.05 });
        subject = { left: b.left, top: b.top, right: b.right, bottom: b.bottom };
      }
      ctx.restore();

      const rim = ctx.createRadialGradient(w * 0.55, h * 0.35, h * 0.05, w * 0.5, h * 0.45, h * 0.72);
      rim.addColorStop(0, "rgba(255,200,120,0.1)");
      rim.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = rim;
      ctx.fillRect(0, 0, w, h);

      finishOgCardCanvas(c, subject, w, h);
    };

    loadArtPack(SLUG).then((pack) => {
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