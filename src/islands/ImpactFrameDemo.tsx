import { useEffect, useRef, useState } from "react";
import gsap from "gsap";
import { useReducedMotion } from "motion/react";
import { demoChromeCss } from "./demo-chrome";

const TOTAL = 24;
const IMPACT = 14;

function inkBackdrop(ctx: CanvasRenderingContext2D, w: number, h: number, intensity: number) {
  const g = ctx.createRadialGradient(w * 0.45, h * 0.55, 20, w * 0.5, h * 0.5, w * 0.85);
  g.addColorStop(0, "#222a3a");
  g.addColorStop(1, "#050508");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);

  for (let i = 0; i < 28; i++) {
    const y = (h / 28) * i + (i % 3) * 2;
    const swell = 0.25 + intensity * 0.55 + (i % 5) * 0.03;
    ctx.strokeStyle = `rgba(255,255,255,${0.03 + intensity * 0.08})`;
    ctx.lineWidth = 1 + (i % 2);
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.bezierCurveTo(w * 0.25, y - 12 * swell, w * 0.55, y + 16 * swell, w, y - 4);
    ctx.stroke();
  }

  ctx.fillStyle = "rgba(0,0,0,0.35)";
  ctx.fillRect(0, h * 0.72, w, h * 0.28);
  for (let x = 0; x < w; x += 48) {
    ctx.fillStyle = `rgba(255,255,255,${0.04 + (x % 96 ? 0 : 0.02)})`;
    ctx.fillRect(x, h * 0.74, 24, 3);
  }
}

/** Samurai strike pose — idle sheath at frame 0, slash at impact. ~Nas (probably) */
function drawPose(ctx: CanvasRenderingContext2D, w: number, h: number, frame: number, flash: boolean) {
  ctx.save();
  if (flash) ctx.filter = "invert(1) contrast(1.25)";
  const t = Math.min(frame, IMPACT) / IMPACT;
  inkBackdrop(ctx, w, h, t);

  if (frame === IMPACT - 1) {
    ctx.globalAlpha = 0.42;
    ctx.translate(22, 0);
  }
  if (frame === IMPACT && !flash) {
    ctx.fillStyle = "rgba(255,255,255,0.18)";
    ctx.fillRect(0, 0, w, h);
  }

  const baseX = w * (0.34 + t * 0.08);
  const baseY = h * 0.62;
  const ang = -0.55 + t * 1.35;

  ctx.translate(baseX, baseY);
  ctx.rotate(ang);

  // Cape / haori
  ctx.fillStyle = "#0f172a";
  ctx.beginPath();
  ctx.moveTo(-34, -50);
  ctx.lineTo(30, -44);
  ctx.lineTo(42, 24);
  ctx.lineTo(-40, 20);
  ctx.closePath();
  ctx.fill();

  // Legs
  ctx.fillStyle = "#111827";
  ctx.fillRect(-16, 14, 14, 58);
  ctx.fillRect(4, 14, 14, 58);

  // Torso
  ctx.fillStyle = "#1e293b";
  ctx.beginPath();
  ctx.moveTo(-22, -38);
  ctx.lineTo(22, -38);
  ctx.lineTo(18, 18);
  ctx.lineTo(-18, 18);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = "#cbd5e1";
  ctx.fillRect(-14, -20, 28, 6);

  // Head
  ctx.fillStyle = "#e2e8f0";
  ctx.beginPath();
  ctx.arc(0, -50, 14, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#0f172a";
  ctx.fillRect(-18, -62, 36, 10);

  const bladeOut = frame >= IMPACT - 2;
  if (!bladeOut) {
    // Idle — katana on shoulder
    ctx.strokeStyle = "#64748b";
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(8, -8);
    ctx.lineTo(52, -36);
    ctx.stroke();
    ctx.fillStyle = "#94a3b8";
    ctx.beginPath();
    ctx.moveTo(6, -10);
    ctx.lineTo(50, -38);
    ctx.lineTo(54, -32);
    ctx.lineTo(10, -4);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = "#475569";
    ctx.fillRect(4, -14, 18, 8);
  } else {
    ctx.fillStyle = frame === IMPACT ? "#fff" : "#e2e8f0";
    ctx.strokeStyle = frame === IMPACT ? "#fff" : "#cbd5e1";
    ctx.lineWidth = frame === IMPACT ? 3 : 2;
    ctx.beginPath();
    ctx.moveTo(14, 2);
    ctx.lineTo(118, -72);
    ctx.lineTo(126, -58);
    ctx.lineTo(26, 16);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    if (frame === IMPACT) {
      ctx.shadowColor = "#fff";
      ctx.shadowBlur = 32;
      ctx.fill();
      ctx.shadowBlur = 0;
    }
    // Motion smear
    ctx.strokeStyle = "rgba(255,255,255,0.35)";
    ctx.lineWidth = 2;
    for (let i = 0; i < 5; i++) {
      ctx.beginPath();
      ctx.moveTo(20 + i * 8, 8 - i * 6);
      ctx.lineTo(90 + i * 6, -40 - i * 8);
      ctx.stroke();
    }
  }

  ctx.restore();
}

function thumb(ctx: CanvasRenderingContext2D, frame: number, w: number, h: number, hit: boolean) {
  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = "#111";
  ctx.fillRect(0, 0, w, h);
  const mini = document.createElement("canvas");
  mini.width = w * 2;
  mini.height = h * 2;
  const m = mini.getContext("2d")!;
  drawPose(m, w * 2, h * 2, frame, hit && frame === IMPACT);
  ctx.drawImage(mini, 0, 0, w, h);
  if (hit) {
    ctx.strokeStyle = "#fff";
    ctx.strokeRect(0.5, 0.5, w - 1, h - 1);
  }
}

export default function ImpactFrameDemo() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const stripRef = useRef<HTMLCanvasElement>(null);
  const [frame, setFrame] = useState(0);
  const [flashOn, setFlashOn] = useState(true);
  const reduced = useReducedMotion();
  const flash = flashOn && frame === IMPACT && !reduced;

  useEffect(() => {
    const c = canvasRef.current;
    if (!c) return;
    const ctx = c.getContext("2d");
    if (!ctx) return;
    const dpr = Math.min(devicePixelRatio || 1, 2);
    const resize = () => {
      const r = c.getBoundingClientRect();
      if (r.width < 2) return;
      c.width = r.width * dpr;
      c.height = r.height * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      drawPose(ctx, r.width, r.height, frame, flash);
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(c);
    return () => ro.disconnect();
  }, [frame, flash]);

  useEffect(() => {
    const s = stripRef.current;
    if (!s) return;
    const ctx = s.getContext("2d");
    if (!ctx) return;
    const cellW = 32;
    const cellH = 44;
    s.width = TOTAL * (cellW + 4);
    s.height = cellH;
    for (let i = 0; i < TOTAL; i++) {
      const ox = i * (cellW + 4);
      ctx.fillStyle = i === frame ? "#1e3a5f" : "#0a0a0a";
      ctx.fillRect(ox, 0, cellW, cellH);
      thumb(ctx, i, cellW, cellH, i === IMPACT);
      if (i === frame) {
        ctx.strokeStyle = "#38bdf8";
        ctx.lineWidth = 2;
        ctx.strokeRect(ox + 1, 1, cellW - 2, cellH - 2);
      }
    }
  }, [frame]);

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
            Frame {frame} / {TOTAL - 1}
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
        <canvas ref={stripRef} className="imp-film" role="slider" aria-valuenow={frame} aria-valuemin={0} aria-valuemax={TOTAL - 1} aria-label="Frame strip" />
      </div>
      <p className="imp-caption">
        {frame === IMPACT ? "Impact frame — scrub the strip; frame 14 is the flash." : "Speed lines, smear, then the held flash frame."}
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
        .imp-film { display: block; height: 44px; max-width: 100%; }
        .imp-caption { margin: 0; font-size: 0.88rem; opacity: 0.85; }
      `}</style>
    </div>
  );
}