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

function drawBackdrop(ctx: CanvasRenderingContext2D, pack: ArtPack, ww: number, hh: number) {
  const og = assetByFile(pack, "og-hero.webp");
  if (og) {
    ctx.drawImage(og.img, 0, 0, ww, hh);
    return;
  }
  const bg = assetByFile(pack, "bg-1-floor.webp");
  if (!bg) return;
  const scale = Math.max(ww / bg.img.width, hh / bg.img.height) * 1.08;
  const dw = bg.img.width * scale;
  const dh = bg.img.height * scale;
  ctx.drawImage(bg.img, (ww - dw) / 2, hh - dh, dw, dh);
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
      drawBackdrop(ctx, pack, w, h);

      const floorY = h * 0.92;
      const leader = assetByFile(pack, "server-leader.webp");
      const follower = assetByFile(pack, "server-idle.webp");
      let subject: OgSubjectBounds | null = null;
      if (leader && follower) {
        const scale = (h * 0.24) / leader.img.height;
        const nodes = [
          { x: w * 0.28, sprite: follower, crown: false },
          { x: w * 0.48, sprite: leader, crown: true },
          { x: w * 0.68, sprite: follower, crown: false },
        ];
        for (const n of nodes) {
          drawSprite(ctx, n.sprite.img, n.sprite.meta, n.x, floorY, scale);
          const b = spriteBounds(n.sprite.img, n.sprite.meta, n.x, floorY, scale);
          subject = subject ? unionOgBounds(subject, b) : b;
          if (n.crown) {
            const crown = assetByFile(pack, "fx-crown.webp");
            if (crown) {
              drawSprite(ctx, crown.img, crown.meta, n.x, b.top + 4, scale * 0.28);
            }
          }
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