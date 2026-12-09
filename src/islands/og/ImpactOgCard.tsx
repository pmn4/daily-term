import { useEffect, useRef } from "react";
import { assetByFile, drawSprite, loadArtPack, spriteBounds, type ArtPack, type SpriteBounds } from "../art-pack";
import { finishOgCardCanvas, OG_SCENE_HEIGHT, OG_SCENE_WIDTH, type OgSubjectBounds } from "../../lib/og-card";

const SLUG = "impact-frame";
const IMPACT = 14;

type FramePose = {
  bg: "inkwash" | "flash";
  sprite: string;
  scaleMul: number;
  footShiftX: number;
  footShiftY: number;
  rotation: number;
  squashX: number;
  squashY: number;
  speedlines: boolean;
  speedlineAlpha: number;
  flashOverlay: boolean;
  zoom: number;
  shake: number;
};

function poseForImpact(flashOn: boolean): FramePose {
  return {
    bg: flashOn ? "flash" : "inkwash",
    sprite: flashOn ? "ronin-strike-impact.webp" : "ronin-strike.webp",
    scaleMul: 1.08,
    footShiftX: 0.15,
    footShiftY: -0.008,
    rotation: 0.16,
    squashX: 1.14,
    squashY: 0.86,
    speedlines: true,
    speedlineAlpha: 0.92,
    flashOverlay: flashOn,
    zoom: 1.08,
    shake: 0,
  };
}

function drawScene(ctx: CanvasRenderingContext2D, pack: ArtPack, w: number, h: number, flashOn: boolean): SpriteBounds | null {
  const pose = poseForImpact(flashOn);
  ctx.save();
  ctx.translate(w / 2, h / 2);
  ctx.scale(pose.zoom, pose.zoom);
  ctx.translate(-w / 2, -h / 2);

  const bgFile = pose.bg === "flash" ? "bg-1-inkwash-flash.webp" : "bg-1-inkwash.webp";
  const bg = assetByFile(pack, bgFile);
  let footY = h * 0.84;
  if (bg) {
    const scale = Math.max(w / bg.img.width, h / bg.img.height) * 1.05;
    const dw = bg.img.width * scale;
    const dh = bg.img.height * scale;
    footY = h - dh * 0.17;
    ctx.drawImage(bg.img, (w - dw) / 2, h - dh, dw, dh);
  }

  const idle = assetByFile(pack, "ronin-idle.webp");
  const baseScale = idle ? (h * 0.68) / idle.img.height : 0.55;
  const footX = w * 0.44 + w * pose.footShiftX;
  const sprScale = baseScale * pose.scaleMul;

  let charBounds: SpriteBounds | null = null;
  const spr = assetByFile(pack, pose.sprite);
  if (spr) {
    drawSprite(ctx, spr.img, spr.meta, footX, footY + h * pose.footShiftY, sprScale, {
      rotation: pose.rotation,
      squashX: pose.squashX,
      squashY: pose.squashY,
    });
    charBounds = spriteBounds(spr.img, spr.meta, footX, footY + h * pose.footShiftY, sprScale, {
      squashX: pose.squashX,
      squashY: pose.squashY,
    });
  }

  const fx = assetByFile(pack, "fx-speedlines.webp");
  if (fx && pose.speedlines) {
    ctx.save();
    ctx.globalAlpha = pose.speedlineAlpha;
    const scale = Math.max(w / fx.img.width, h / fx.img.height);
    const dw = fx.img.width * scale;
    const dh = fx.img.height * scale;
    ctx.drawImage(fx.img, (w - dw) / 2, (h - dh) / 2, dw, dh);
    ctx.restore();
  }
  if (pose.flashOverlay) {
    ctx.fillStyle = "rgba(255,255,255,0.18)";
    ctx.fillRect(0, 0, w, h);
  }

  ctx.restore();
  return charBounds;
}

export default function ImpactOgCard() {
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
      const bounds = drawScene(ctx, pack, w, h, true);
      const subject: OgSubjectBounds | null = bounds
        ? { left: bounds.left, top: bounds.top, right: bounds.right, bottom: bounds.bottom }
        : null;
      finishOgCardCanvas(c, subject, w, h);
      c.dataset.dtImpactFrame = String(IMPACT);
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