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

/** Room backdrop only — sprites are composed in code (one crowned leader). */
function drawRoomBackdrop(ctx: CanvasRenderingContext2D, pack: ArtPack, ww: number, hh: number) {
  const bg =
    assetByFile(pack, "bg-1-scene.webp") ?? assetByFile(pack, "og-hero.webp");
  if (!bg) {
    const g = ctx.createLinearGradient(0, 0, 0, hh);
    g.addColorStop(0, "#1e293b");
    g.addColorStop(1, "#0f172a");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, ww, hh);
    return;
  }
  const scale = Math.max(ww / bg.img.width, hh / bg.img.height) * 1.04;
  const dw = bg.img.width * scale;
  const dh = bg.img.height * scale;
  ctx.drawImage(bg.img, (ww - dw) / 2, (hh - dh) / 2, dw, dh);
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
      drawRoomBackdrop(ctx, pack, w, h);

      const floorY = h * 0.9;
      const leader = assetByFile(pack, "server-leader.webp");
      const follower = assetByFile(pack, "server-idle.webp");
      let subject: OgSubjectBounds | null = null;
      if (leader && follower) {
        const scale = (h * 0.42) / leader.img.height;
        const nodes = [
          { x: w * 0.28, sprite: follower, dim: 0.9 },
          { x: w * 0.5, sprite: leader, dim: 1 },
          { x: w * 0.72, sprite: follower, dim: 0.9 },
        ];
        for (const n of nodes) {
          ctx.save();
          ctx.globalAlpha = n.dim;
          drawSprite(ctx, n.sprite.img, n.sprite.meta, n.x, floorY, scale * n.dim);
          ctx.restore();
          const b = spriteBounds(n.sprite.img, n.sprite.meta, n.x, floorY, scale * n.dim);
          subject = subject ? unionOgBounds(subject, b) : b;
        }
      }
      finishOgCardCanvas(c, subject, w, h);
    };

    loadArtPack(SLUG, { includeOg: true })
      .then((pack) => {
        if (!cancelled) paint(pack);
      })
      .catch(() => finishOgCardCanvas(c, null, OG_SCENE_WIDTH, OG_SCENE_HEIGHT));
    return () => {
      cancelled = true;
    };
  }, []);

  return <canvas ref={canvasRef} className="og-card__scene-canvas" aria-hidden="true" />;
}