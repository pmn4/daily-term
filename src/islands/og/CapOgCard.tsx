import { useEffect, useRef } from "react";
import {
  assetByFile,
  drawSprite,
  loadArtPack,
  spriteBounds,
  unionBounds,
  type ArtPack,
  type SpriteBounds,
} from "../art-pack";
import { finishOgCardCanvas, OG_SCENE_HEIGHT, OG_SCENE_WIDTH, unionOgBounds, type OgSubjectBounds } from "../../lib/og-card";

const SLUG = "cap-theorem";
const PILL_H = 20;
const PILL_PAD_X = 8;

function drawBackdrop(ctx: CanvasRenderingContext2D, pack: ArtPack, ww: number, hh: number) {
  const bg = assetByFile(pack, "bg-1-datacenter.webp");
  if (!bg) return;
  const scale = Math.max(ww / bg.img.width, hh / bg.img.height) * 1.08;
  const dw = bg.img.width * scale;
  const dh = bg.img.height * scale;
  ctx.drawImage(bg.img, (ww - dw) / 2, hh - dh, dw, dh);
}

function drawLabelPill(ctx: CanvasRenderingContext2D, x: number, baselineY: number, text: string, fg: string): OgSubjectBounds {
  ctx.font = "bold 13px ui-monospace, monospace";
  const textW = ctx.measureText(text).width;
  const left = x - textW / 2 - PILL_PAD_X;
  const top = baselineY - PILL_H;
  ctx.fillStyle = "rgba(6,12,20,0.92)";
  ctx.beginPath();
  ctx.roundRect(left, top, textW + PILL_PAD_X * 2, PILL_H, 6);
  ctx.fill();
  ctx.strokeStyle = "rgba(45,212,191,0.4)";
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.fillStyle = fg;
  ctx.textAlign = "center";
  ctx.fillText(text, x, baselineY - 6);
  return { left, top, right: left + textW + PILL_PAD_X * 2, bottom: baselineY };
}

function drawPartition(ctx: CanvasRenderingContext2D, cx: number, topY: number, bottomY: number) {
  const grad = ctx.createLinearGradient(cx - 8, 0, cx + 8, 0);
  grad.addColorStop(0, "rgba(251,191,36,0)");
  grad.addColorStop(0.5, "rgba(251,191,36,0.95)");
  grad.addColorStop(1, "rgba(251,191,36,0)");
  ctx.fillStyle = grad;
  ctx.fillRect(cx - 7, topY, 14, bottomY - topY);
}

function drawMismatch(ctx: CanvasRenderingContext2D, x: number, y: number) {
  ctx.save();
  ctx.font = "bold 22px ui-monospace, monospace";
  ctx.fillStyle = "#fda4af";
  ctx.textAlign = "center";
  ctx.fillText("≠", x, y);
  ctx.restore();
}

function layoutReplicas(pack: ArtPack, ww: number, hh: number) {
  const idle = assetByFile(pack, "replica-split.webp");
  const floorY = hh * 0.9;
  const leftX = ww * 0.24;
  const rightX = ww * 0.76;
  const centerX = ww * 0.5;
  if (!idle) return { scale: 0.5, floorY, leftX, rightX, centerX };

  let scale = (hh * 0.62) / idle.img.height;
  for (let i = 0; i < 8; i++) {
    const l = spriteBounds(idle.img, idle.meta, leftX, floorY, scale);
    const r = spriteBounds(idle.img, idle.meta, rightX, floorY, scale, { flipX: true });
    const u = unionBounds(l, r);
    scale = Math.min(scale, ((ww * 0.88) / (u.right - u.left)) * scale, 0.85);
  }
  return { scale, floorY, leftX, rightX, centerX };
}

export default function CapOgCard() {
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

      drawBackdrop(ctx, pack, w, h);
      const layout = layoutReplicas(pack, w, h);
      const sprite = assetByFile(pack, "replica-split.webp");
      let subject: OgSubjectBounds | null = null;

      if (sprite) {
        drawSprite(ctx, sprite.img, sprite.meta, layout.leftX, layout.floorY, layout.scale);
        drawSprite(ctx, sprite.img, sprite.meta, layout.rightX, layout.floorY, layout.scale, { flipX: true });
        const lB = spriteBounds(sprite.img, sprite.meta, layout.leftX, layout.floorY, layout.scale);
        const rB = spriteBounds(sprite.img, sprite.meta, layout.rightX, layout.floorY, layout.scale, { flipX: true });
        const stage = unionBounds(lB, rB);
        subject = { left: stage.left, top: stage.top, right: stage.right, bottom: stage.bottom };
      }

      const topY = h * 0.12;
      drawPartition(ctx, layout.centerX, topY, layout.floorY - 6);

      const headY = subject?.top ?? layout.floorY - h * 0.4;
      const pillBaseline = headY - 12;
      const lPill = drawLabelPill(ctx, layout.leftX, pillBaseline, "v2 · citrus", "#fda4af");
      const rPill = drawLabelPill(ctx, layout.rightX, pillBaseline, "v1 · berry", "#7dd3fc");
      const midX = layout.centerX;
      const triApex = pillBaseline - PILL_H - 18;
      ctx.strokeStyle = "#fb923c";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(midX, triApex);
      ctx.lineTo(midX + 12, triApex + 18);
      ctx.lineTo(midX - 12, triApex + 18);
      ctx.closePath();
      ctx.stroke();

      drawMismatch(ctx, layout.leftX + 36, layout.floorY - h * 0.28);
      drawMismatch(ctx, layout.rightX - 36, layout.floorY - h * 0.28);

      const glyphBox: OgSubjectBounds = {
        left: Math.min(lPill.left, rPill.left, midX - 12),
        top: Math.min(triApex, lPill.top, rPill.top),
        right: Math.max(lPill.right, rPill.right, midX + 12),
        bottom: Math.max(lPill.bottom, rPill.bottom, triApex + 18),
      };
      if (subject) subject = unionOgBounds(subject, glyphBox);

      finishOgCardCanvas(c, subject, w, h);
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