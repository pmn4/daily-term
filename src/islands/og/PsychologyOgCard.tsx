import { useEffect, useRef } from "react";
import { getCanvasDpr } from "../../lib/canvas-dpr";
import { assetByFile, drawSprite, loadArtPack, spriteBounds, type ArtPack } from "../art-pack";
import { finishOgCardCanvas, OG_SCENE_HEIGHT, OG_SCENE_WIDTH, unionOgBounds, type OgSubjectBounds } from "../../lib/og-card";

const SLUG = "psychology";

function drawBackdrop(ctx: CanvasRenderingContext2D, pack: ArtPack, ww: number, hh: number) {
  const hero = assetByFile(pack, "og-hero.webp");
  if (hero) {
    const scale = Math.max(ww / hero.img.width, hh / hero.img.height);
    const dw = hero.img.width * scale;
    const dh = hero.img.height * scale;
    ctx.drawImage(hero.img, ww - dw, (hh - dh) / 2, dw, dh);
    return;
  }
  const bg = assetByFile(pack, "bg-1-desk.webp");
  if (!bg) return;
  const scale = Math.max(ww / bg.img.width, hh / bg.img.height) * 1.08;
  const dw = bg.img.width * scale;
  const dh = bg.img.height * scale;
  ctx.drawImage(bg.img, (ww - dw) / 2, hh - dh, dw, dh);
}

export default function PsychologyOgCard() {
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
      const personX = w * 0.62;
      const person = assetByFile(pack, "person-distracted.webp");
      let subject: OgSubjectBounds | null = null;
      if (person) {
        const scale = (h * 0.5) / person.img.height;
        drawSprite(ctx, person.img, person.meta, personX, floorY, scale);
        const b = spriteBounds(person.img, person.meta, personX, floorY, scale);
        subject = { left: b.left, top: b.top, right: b.right, bottom: b.bottom };
      }

      const alert = assetByFile(pack, "fx-alert.webp");
      if (alert) {
        const sc = (h * 0.14) / alert.img.height;
        const ax = w * 0.78;
        const ay = h * 0.35;
        drawSprite(ctx, alert.img, alert.meta, ax, ay, sc);
        const ab = spriteBounds(alert.img, alert.meta, ax, ay, sc);
        subject = subject ? unionOgBounds(subject, ab) : { left: ab.left, top: ab.top, right: ab.right, bottom: ab.bottom };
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