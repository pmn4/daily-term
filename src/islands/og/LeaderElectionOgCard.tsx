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

const SLUG = "leader-election";

function drawBackdropCover(ctx: CanvasRenderingContext2D, pack: ArtPack, ww: number, hh: number) {
  const og = assetByFile(pack, "og-hero.webp");
  if (!og) return;
  const scale = Math.max(ww / og.img.width, hh / og.img.height);
  const dw = og.img.width * scale;
  const dh = og.img.height * scale;
  ctx.drawImage(og.img, (ww - dw) / 2, (hh - dh) / 2, dw, dh);
}

export default function LeaderElectionOgCard() {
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
      drawBackdropCover(ctx, pack, w, h);

      const floorY = h * 0.9;
      const leader = assetByFile(pack, "server-leader.webp");
      const follower = assetByFile(pack, "server-idle.webp");
      let subject: OgSubjectBounds | null = null;
      if (leader && follower) {
        const scale = (h * 0.22) / leader.img.height;
        const nodes = [
          { x: w * 0.28, sprite: follower },
          { x: w * 0.48, sprite: leader },
          { x: w * 0.68, sprite: follower },
        ];
        for (const n of nodes) {
          drawSprite(ctx, n.sprite.img, n.sprite.meta, n.x, floorY, scale);
          const b = spriteBounds(n.sprite.img, n.sprite.meta, n.x, floorY, scale);
          subject = subject ? unionOgBounds(subject, b) : b;
        }
      }
      finishOgCardCanvas(c, subject, w, h);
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