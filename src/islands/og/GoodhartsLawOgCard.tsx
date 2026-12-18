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

const SLUG = "goodharts-law";

function drawBackdrop(ctx: CanvasRenderingContext2D, pack: ArtPack, ww: number, hh: number) {
  const og = assetByFile(pack, "og-hero.webp");
  if (og) {
    const scale = Math.max(ww / og.img.width, hh / og.img.height);
    const dw = og.img.width * scale;
    const dh = og.img.height * scale;
    ctx.drawImage(og.img, (ww - dw) / 2, (hh - dh) / 2, dw, dh);
    return;
  }
  const bg = assetByFile(pack, "bg-1-office.webp");
  if (!bg) return;
  const scale = Math.max(ww / bg.img.width, hh / bg.img.height) * 1.08;
  const dw = bg.img.width * scale;
  const dh = bg.img.height * scale;
  ctx.drawImage(bg.img, (ww - dw) / 2, hh - dh, dw, dh);
}

export default function GoodhartsLawOgCard() {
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
      const charX = w * 0.62;
      const worker = assetByFile(pack, "engineer-worry.webp") ?? assetByFile(pack, "engineer-game.webp");
      let subject: OgSubjectBounds | null = null;
      if (worker) {
        const scale = (h * 0.4) / worker.img.height;
        drawSprite(ctx, worker.img, worker.meta, charX, floorY, scale);
        const b = spriteBounds(worker.img, worker.meta, charX, floorY, scale);
        subject = { left: b.left, top: b.top, right: b.right, bottom: b.bottom };
      }

      finishOgCardCanvas(c, subject, w, h);
    };

    loadArtPack(SLUG).then((pack) => {
      if (cancelled || !pack.ready) return;
      paint(pack);
    });

    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <canvas ref={canvasRef} className="og-card-canvas" width={OG_SCENE_WIDTH} height={OG_SCENE_HEIGHT} aria-hidden="true" />
  );
}