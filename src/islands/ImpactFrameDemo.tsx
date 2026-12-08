import { useEffect, useRef, useState } from "react";
import gsap from "gsap";
import { useReducedMotion } from "motion/react";
import { demoChromeCss } from "./demo-chrome";
import {
  assetByFile,
  drawArtSkeleton,
  drawSprite,
  loadArtPack,
  reportStageCharacterMetrics,
  spriteBounds,
  type ArtPack,
  type SpriteBounds,
} from "./art-pack";

const SLUG = "impact-frame";
const TOTAL = 24;
const IMPACT = 14;
const SMEAR_MUL = 0.75;
const CELL_W = 36;
const CELL_GAP = 4;
const STRIDE = CELL_W + CELL_GAP;

type FrameSpec = {
  bg: "inkwash" | "flash";
  sprite?: string;
  scaleMul?: number;
  speedlines?: boolean;
  flashOverlay?: boolean;
};

function frameSpec(frame: number, flashOn: boolean): FrameSpec {
  if (frame < 5) return { bg: "inkwash", sprite: "ronin-idle.webp", scaleMul: 1 };
  if (frame < 9) return { bg: "inkwash", sprite: "ronin-windup.webp", scaleMul: 1 };
  if (frame < 12) return { bg: "inkwash", sprite: "ronin-smear.webp", scaleMul: SMEAR_MUL };
  if (frame === IMPACT && flashOn) {
    return {
      bg: "flash",
      sprite: "ronin-strike-impact.webp",
      scaleMul: 1,
      speedlines: true,
      flashOverlay: true,
    };
  }
  if (frame === IMPACT) {
    return { bg: "inkwash", sprite: "ronin-strike.webp", scaleMul: 1, speedlines: true };
  }
  if (frame < IMPACT) return { bg: "inkwash", sprite: "ronin-strike.webp", scaleMul: 1 };
  return { bg: "inkwash", sprite: "ronin-follow.webp", scaleMul: 1 };
}

function drawImpactScene(
  ctx: CanvasRenderingContext2D,
  pack: ArtPack,
  w: number,
  h: number,
  frame: number,
  flashOn: boolean
): SpriteBounds | null {
  const spec = frameSpec(frame, flashOn);
  const bgFile = spec.bg === "flash" ? "bg-1-inkwash-flash.webp" : "bg-1-inkwash.webp";
  const bg = assetByFile(pack, bgFile);
  let footY = h * 0.82;
  if (bg) {
    const scale = Math.max(w / bg.img.width, h / bg.img.height);
    const dw = bg.img.width * scale;
    const dh = bg.img.height * scale;
    footY = h - dh * 0.19;
    ctx.drawImage(bg.img, (w - dw) / 2, h - dh, dw, dh);
  }

  const idle = assetByFile(pack, "ronin-idle.webp");
  const baseScale = idle ? (h * 0.6) / idle.img.height : 0.5;
  const footX = w * 0.42;
  const sprScale = baseScale * (spec.scaleMul ?? 1);

  let charBounds: SpriteBounds | null = null;
  if (spec.sprite) {
    const spr = assetByFile(pack, spec.sprite);
    if (spr) {
      drawSprite(ctx, spr.img, spr.meta, footX, footY, sprScale);
      charBounds = spriteBounds(spr.img, spr.meta, footX, footY, sprScale);
    }
  }

  if (spec.speedlines) {
    const fx = assetByFile(pack, "fx-speedlines.webp");
    if (fx) {
      ctx.save();
      ctx.globalAlpha = frame === IMPACT ? 0.85 : 0.45;
      const scale = Math.max(w / fx.img.width, h / fx.img.height);
      const dw = fx.img.width * scale;
      const dh = fx.img.height * scale;
      ctx.drawImage(fx.img, (w - dw) / 2, (h - dh) / 2, dw, dh);
      ctx.restore();
    }
  }
  if (spec.flashOverlay) {
    ctx.fillStyle = "rgba(255,255,255,0.12)";
    ctx.fillRect(0, 0, w, h);
  }
  return charBounds;
}

export default function ImpactFrameDemo() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const stripRef = useRef<HTMLCanvasElement>(null);
  const packRef = useRef<ArtPack | null>(null);
  const [artReady, setArtReady] = useState(false);
  const [frame, setFrame] = useState(0);
  const [flashOn, setFlashOn] = useState(true);
  const reduced = useReducedMotion();
  const displayFrame = reduced ? IMPACT : frame;

  useEffect(() => {
    loadArtPack(SLUG).then((p) => {
      packRef.current = p;
      setArtReady(true);
    });
  }, []);

  useEffect(() => {
    const c = canvasRef.current;
    const pack = packRef.current;
    if (!c) return;
    const ctx = c.getContext("2d");
    if (!ctx) return;
    const dpr = Math.min(devicePixelRatio || 1, 2);
    const resize = () => {
      const r = c.getBoundingClientRect();
      if (r.width < 2) return;
      c.width = Math.round(r.width * dpr);
      c.height = Math.round(r.height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      if (!pack?.ready) {
        drawArtSkeleton(ctx, r.width, r.height, "#e2e8f0");
        reportStageCharacterMetrics(c, null, r.width, r.height);
      } else {
        const bounds = drawImpactScene(ctx, pack, r.width, r.height, displayFrame, flashOn);
        reportStageCharacterMetrics(c, bounds, r.width, r.height);
      }
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(c);
    return () => ro.disconnect();
  }, [displayFrame, flashOn, artReady, reduced]);

  useEffect(() => {
    const s = stripRef.current;
    const pack = packRef.current;
    if (!s || !pack?.ready) return;
    const ctx = s.getContext("2d");
    if (!ctx) return;
    const cellH = 48;
    const dpr = 2;
    s.width = TOTAL * STRIDE * dpr;
    s.height = cellH * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    for (let i = 0; i < TOTAL; i++) {
      const ox = i * STRIDE;
      ctx.fillStyle = i === displayFrame ? "#1e3a5f" : "#0a0a0a";
      ctx.fillRect(ox, 0, CELL_W, cellH);
      const mini = document.createElement("canvas");
      mini.width = CELL_W * 2;
      mini.height = cellH * 2;
      const m = mini.getContext("2d")!;
      drawImpactScene(m, pack, CELL_W * 2, cellH * 2, i, flashOn && i === IMPACT);
      ctx.drawImage(mini, ox, 0, CELL_W, cellH);
      if (i === IMPACT) {
        ctx.strokeStyle = "#fff";
        ctx.lineWidth = 1;
        ctx.strokeRect(ox + 0.5, 0.5, CELL_W - 1, cellH - 1);
      }
      if (i === displayFrame) {
        ctx.strokeStyle = "#38bdf8";
        ctx.lineWidth = 2;
        ctx.strokeRect(ox + 1, 1, CELL_W - 2, cellH - 2);
      }
    }
  }, [displayFrame, flashOn, artReady]);

  const scrubToPointer = (clientX: number) => {
    const s = stripRef.current;
    if (!s) return;
    const rect = s.getBoundingClientRect();
    const x = clientX - rect.left;
    const cellIdx = Math.max(0, Math.min(TOTAL - 1, Math.floor((x / rect.width) * TOTAL)));
    setFrame(cellIdx);
  };

  useEffect(() => {
    const s = stripRef.current;
    if (!s || reduced) return;
    const onDown = (e: PointerEvent) => {
      s.setPointerCapture(e.pointerId);
      scrubToPointer(e.clientX);
    };
    const onMove = (e: PointerEvent) => {
      if (e.buttons) scrubToPointer(e.clientX);
    };
    s.addEventListener("pointerdown", onDown);
    s.addEventListener("pointermove", onMove);
    return () => {
      s.removeEventListener("pointerdown", onDown);
      s.removeEventListener("pointermove", onMove);
    };
  }, [artReady, reduced]);

  const play = () => {
    if (reduced) {
      setFrame(IMPACT);
      return;
    }
    const tl = gsap.timeline();
    setFrame(0);
    for (let i = 1; i <= IMPACT + 4; i++) {
      tl.add(() => setFrame(i));
      tl.to({}, { duration: i === IMPACT ? 0.09 : 0.038 });
    }
  };

  return (
    <div className="dt-demo-root imp">
      <div className="imp-controls">
        <label className="dt-toggle">
          <input type="checkbox" checked={flashOn} onChange={(e) => setFlashOn(e.target.checked)} />
          <span className="dt-toggle-ui" aria-hidden="true" />
          Impact flash (invert)
        </label>
        <div className="imp-transport dt-transport">
          <button type="button" aria-label="Previous frame" onClick={() => setFrame((f) => Math.max(0, f - 1))}>
            ‹
          </button>
          <span className="imp-frame-label">
            Frame {displayFrame} / {TOTAL - 1}
          </span>
          <button type="button" aria-label="Next frame" onClick={() => setFrame((f) => Math.min(TOTAL - 1, f + 1))}>
            ›
          </button>
          <button type="button" className="play" onClick={play}>
            Play strike
          </button>
        </div>
      </div>
      <canvas ref={canvasRef} className="imp-stage" aria-label="Impact frame animation" />
      <div className="imp-film-wrap">
        <canvas
          ref={stripRef}
          className="imp-film"
          role="slider"
          aria-valuenow={displayFrame}
          aria-valuemin={0}
          aria-valuemax={TOTAL - 1}
          aria-label="Frame strip — drag to scrub"
        />
      </div>
      <p className="imp-caption">
        {displayFrame === IMPACT
          ? "Impact frame — scrub the strip; frame 14 is the flash."
          : "Ink wash, smear, then the held flash frame. Drag the film strip to scrub."}
      </p>
      <style>{demoChromeCss}{`
        .imp { display: flex; flex-direction: column; gap: 0.55rem; --demo-accent: #38bdf8; }
        .imp-controls { display: flex; flex-wrap: wrap; gap: 0.65rem; align-items: center; padding: 0.65rem 0.85rem; background: rgba(0,0,0,0.45); border-radius: 12px; border: 1px solid rgba(255,255,255,0.12); font-size: 0.9rem; }
        .imp-transport { display: flex; gap: 0.35rem; align-items: center; flex-wrap: wrap; }
        .imp-transport button { padding: 0.5rem 0.85rem; border-radius: 10px; border: 1px solid rgba(255,255,255,0.15); background: rgba(255,255,255,0.06); cursor: pointer; }
        .imp-transport .play { font-weight: 700; padding: 0.5rem 1rem; }
        .imp-frame-label { min-width: 7.5rem; text-align: center; font-variant-numeric: tabular-nums; }
        .imp-stage { width: 100%; max-width: 100%; height: min(46vw, 400px); min-height: 280px; border-radius: 18px; border: 2px solid rgba(255,255,255,0.15); box-shadow: 0 28px 80px rgba(0,0,0,0.55); }
        .imp-film-wrap { overflow-x: auto; max-width: 100%; padding: 8px; background: linear-gradient(180deg,#222,#0a0a0a); border-radius: 12px; border: 1px solid #444; }
        .imp-film { display: block; height: 48px; max-width: 100%; touch-action: none; cursor: pointer; }
        .imp-caption { margin: 0; font-size: 0.88rem; opacity: 0.85; }
      `}</style>
    </div>
  );
}