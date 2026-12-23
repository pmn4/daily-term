import { useEffect, useRef } from "react";
import { getCanvasDpr } from "../../lib/canvas-dpr";
import { assetByFile, drawSprite, loadArtPack, spriteBounds, type ArtPack } from "../art-pack";
import {
  finishOgCardCanvas,
  OG_SCENE_HEIGHT,
  OG_SCENE_WIDTH,
  unionOgBounds,
  type OgSubjectBounds,
} from "../../lib/og-card";

const SLUG = "lamport-clocks";

function drawBackdrop(ctx: CanvasRenderingContext2D, pack: ArtPack, ww: number, hh: number) {
  const og = assetByFile(pack, "og-hero.webp");
  if (og) {
    ctx.drawImage(og.img, 0, 0, ww, hh);
    return;
  }
  const bg = assetByFile(pack, "bg-1-ops.webp");
  if (!bg) return;
  const scale = Math.max(ww / bg.img.width, hh / bg.img.height) * 1.08;
  const dw = bg.img.width * scale;
  const dh = bg.img.height * scale;
  ctx.drawImage(bg.img, (ww - dw) / 2, hh - dh, dw, dh);
}

function drawClockPill(ctx: CanvasRenderingContext2D, x: number, y: number, text: string): OgSubjectBounds {
  ctx.font = "bold 15px ui-monospace, monospace";
  const pad = 10;
  const w = ctx.measureText(text).width + pad * 2;
  const h = 28;
  const left = x - w / 2;
  const top = y;
  ctx.fillStyle = "rgba(6,14,26,0.92)";
  ctx.beginPath();
  ctx.roundRect(left, top, w, h, 6);
  ctx.fill();
  ctx.strokeStyle = "rgba(251,191,36,0.55)";
  ctx.stroke();
  ctx.fillStyle = "#fcd34d";
  ctx.textAlign = "center";
  ctx.fillText(text, x, y + 19);
  return { left, top, right: left + w, bottom: top + h };
}

export default function LamportClocksOgCard() {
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
      const nodes = [
        { x: w * 0.46, label: "L=2@A" },
        { x: w * 0.6, label: "L=3@B" },
        { x: w * 0.74, label: "L=3@C" },
      ];
      const sprite = assetByFile(pack, "node-tick.webp") ?? assetByFile(pack, "node-idle.webp");
      let subject: OgSubjectBounds | null = null;
      if (sprite) {
        const scale = (h * 0.26) / sprite.img.height;
        for (const n of nodes) {
          drawSprite(ctx, sprite.img, sprite.meta, n.x, floorY, scale);
          const b = spriteBounds(sprite.img, sprite.meta, n.x, floorY, scale);
          const box: OgSubjectBounds = { left: b.left, top: b.top, right: b.right, bottom: b.bottom };
          subject = subject ? unionOgBounds(subject, box) : box;
        }
      }

      const env = assetByFile(pack, "fx-envelope.webp");
      if (env) {
        const scale = (h * 0.12) / env.img.height;
        drawSprite(ctx, env.img, env.meta, w * 0.54, h * 0.42, scale);
        const eb = spriteBounds(env.img, env.meta, w * 0.54, h * 0.42, scale);
        const fx: OgSubjectBounds = { left: eb.left, top: eb.top, right: eb.right, bottom: eb.bottom };
        subject = subject ? unionOgBounds(subject, fx) : fx;
      }

      const pill = drawClockPill(ctx, w * 0.55, h * 0.1, "1@A → 2@B");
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

  return <canvas ref={canvasRef} className="og-card__scene-canvas" aria-hidden="true" />;
}