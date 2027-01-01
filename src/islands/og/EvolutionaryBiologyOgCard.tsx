import { useEffect, useRef } from "react";
import { getCanvasDpr } from "../../lib/canvas-dpr";
import { assetByFile, drawSprite, loadArtPack, spriteBounds, type ArtPack } from "../art-pack";
import { finishOgCardCanvas, OG_SCENE_HEIGHT, OG_SCENE_WIDTH, unionOgBounds, type OgSubjectBounds } from "../../lib/og-card";

const SLUG = "evolutionary-biology";

function drawBackdrop(ctx: CanvasRenderingContext2D, pack: ArtPack, ww: number, hh: number) {
  const hero = assetByFile(pack, "og-hero.webp");
  if (hero) {
    const scale = Math.max(ww / hero.img.width, hh / hero.img.height);
    const dw = hero.img.width * scale;
    const dh = hero.img.height * scale;
    ctx.drawImage(hero.img, ww - dw, (hh - dh) / 2, dw, dh);
    return;
  }
  const bg = assetByFile(pack, "bg-1-shore.webp");
  if (!bg) return;
  const scale = Math.max(ww / bg.img.width, hh / bg.img.height) * 1.08;
  const dw = bg.img.width * scale;
  const dh = bg.img.height * scale;
  ctx.drawImage(bg.img, (ww - dw) / 2, hh - dh, dw, dh);
}

export default function EvolutionaryBiologyOgCard() {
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
      const floorY = h * 0.86;
      const bx = w * 0.68;
      const bird = assetByFile(pack, "finch-crack.webp") ?? assetByFile(pack, "finch-thick.webp");
      let subject: OgSubjectBounds | null = null;
      if (bird) {
        const scale = (h * 0.42) / bird.img.height;
        drawSprite(ctx, bird.img, bird.meta, bx, floorY, scale);
        const b = spriteBounds(bird.img, bird.meta, bx, floorY, scale);
        subject = { left: b.left, top: b.top, right: b.right, bottom: b.bottom };
      }
      const seeds = assetByFile(pack, "fx-seeds.webp");
      if (seeds) {
        const sc = (h * 0.1) / seeds.img.height;
        const sx = w * 0.58;
        drawSprite(ctx, seeds.img, seeds.meta, sx, floorY, sc);
        const sb = spriteBounds(seeds.img, seeds.meta, sx, floorY, sc);
        subject = subject ? unionOgBounds(subject, sb) : { left: sb.left, top: sb.top, right: sb.right, bottom: sb.bottom };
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
    <canvas
      ref={canvasRef}
      className="og-card-canvas"
      width={OG_SCENE_WIDTH}
      height={OG_SCENE_HEIGHT}
      aria-hidden="true"
    />
  );
}