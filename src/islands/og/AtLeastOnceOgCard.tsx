import { useEffect, useRef } from "react";
import { getCanvasDpr } from "../../lib/canvas-dpr";
import {
  assetByFile,
  drawSprite,
  loadArtPack,
  spriteBounds,
  type ArtPack,
} from "../art-pack";
import { finishOgCardCanvas, OG_SCENE_HEIGHT, OG_SCENE_WIDTH, unionOgBounds, type OgSubjectBounds } from "../../lib/og-card";

const SLUG = "at-least-once";

function drawBackdrop(ctx: CanvasRenderingContext2D, pack: ArtPack, ww: number, hh: number) {
  const og = assetByFile(pack, "og-hero.webp");
  if (og) {
    ctx.drawImage(og.img, 0, 0, ww, hh);
    return;
  }
  const bg = assetByFile(pack, "bg-1-pipeline.webp");
  if (!bg) return;
  const scale = Math.max(ww / bg.img.width, hh / bg.img.height) * 1.08;
  const dw = bg.img.width * scale;
  const dh = bg.img.height * scale;
  ctx.drawImage(bg.img, (ww - dw) / 2, hh - dh, dw, dh);
}

function drawCounterPill(ctx: CanvasRenderingContext2D, x: number, y: number, text: string): OgSubjectBounds {
  ctx.font = "bold 14px ui-monospace, monospace";
  const pad = 10;
  const w = ctx.measureText(text).width + pad * 2;
  const h = 26;
  const left = x - w / 2;
  const top = y;
  ctx.fillStyle = "rgba(6,14,26,0.92)";
  ctx.beginPath();
  ctx.roundRect(left, top, w, h, 6);
  ctx.fill();
  ctx.strokeStyle = "rgba(251,146,60,0.55)";
  ctx.stroke();
  ctx.fillStyle = "#fff7ed";
  ctx.textAlign = "center";
  ctx.fillText(text, x, y + 18);
  return { left, top, right: left + w, bottom: top + h };
}

export default function AtLeastOnceOgCard() {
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
      const floorY = h * 0.88;
      const workerX = w * 0.5;
      const worker = assetByFile(pack, "worker-dup.webp");
      let subject: OgSubjectBounds | null = null;
      if (worker) {
        const scale = (h * 0.42) / worker.img.height;
        drawSprite(ctx, worker.img, worker.meta, workerX, floorY, scale);
        const b = spriteBounds(worker.img, worker.meta, workerX, floorY, scale);
        subject = { left: b.left, top: b.top, right: b.right, bottom: b.bottom };
      }

      const dup = assetByFile(pack, "fx-dup-stack.webp");
      if (dup) {
        const scale = (h * 0.16) / dup.img.height;
        drawSprite(ctx, dup.img, dup.meta, w * 0.66, h * 0.42, scale);
        const db = spriteBounds(dup.img, dup.meta, w * 0.66, h * 0.42, scale);
        const fxBox: OgSubjectBounds = {
          left: db.left,
          top: db.top,
          right: db.right,
          bottom: db.bottom,
        };
        subject = subject ? unionOgBounds(subject, fxBox) : fxBox;
      }

      const pill = drawCounterPill(ctx, w * 0.58, h * 0.2, "×2 retry");
      subject = subject ? unionOgBounds(subject, pill) : pill;

      if (!cancelled) finishOgCardCanvas(c, subject, w, h);
    };

    loadArtPack(SLUG).then((pack) => {
      if (!cancelled) paint(pack);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <canvas ref={canvasRef} className="og-card-canvas" width={OG_SCENE_WIDTH} height={OG_SCENE_HEIGHT} aria-hidden="true" />
  );
}