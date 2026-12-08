import { useEffect, useRef, useState } from "react";
import gsap from "gsap";
import { useReducedMotion } from "motion/react";

const TOTAL = 24;
const IMPACT = 14;

function drawPose(ctx: CanvasRenderingContext2D, w: number, h: number, frame: number, flash: boolean) {
  ctx.save();
  if (flash) ctx.filter = "invert(1) contrast(1.25)";
  const g = ctx.createRadialGradient(w / 2, h * 0.6, 10, w / 2, h * 0.6, w);
  g.addColorStop(0, "#1a2030");
  g.addColorStop(1, "#030305");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);

  const t = Math.min(frame, IMPACT) / IMPACT;
  for (let i = 0; i < 22; i++) {
    const y = (h / 22) * i;
    ctx.strokeStyle = `rgba(255,255,255,${0.04 + t * 0.12})`;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(w * (0.35 + t * 0.5), y + (i % 2 ? 10 : -6));
    ctx.stroke();
  }

  const cx = w * 0.38 + t * 50;
  const cy = h * 0.58;
  const ang = -0.9 + t * 1.5;

  if (frame === IMPACT - 1) {
    ctx.globalAlpha = 0.45;
    ctx.translate(28, 0);
  }
  if (frame === IMPACT && !flash) {
    ctx.fillStyle = "rgba(255,255,255,0.2)";
    ctx.fillRect(0, 0, w, h);
  }

  ctx.translate(cx, cy);
  ctx.rotate(ang);
  ctx.fillStyle = "#0a0a0a";
  ctx.strokeStyle = frame === IMPACT ? "#fff" : "#cbd5e1";
  ctx.lineWidth = frame === IMPACT ? 3 : 2;
  ctx.fillRect(-18, 20, 36, 70);
  ctx.strokeRect(-18, 20, 36, 70);
  ctx.beginPath();
  ctx.moveTo(12, 5);
  ctx.lineTo(120, -55);
  ctx.lineTo(128, -42);
  ctx.lineTo(22, 18);
  ctx.closePath();
  ctx.fillStyle = frame >= IMPACT - 1 ? "#f8fafc" : "#94a3b8";
  ctx.fill();
  ctx.stroke();
  if (frame === IMPACT) {
    ctx.shadowColor = "#fff";
    ctx.shadowBlur = 35;
    ctx.fill();
    ctx.shadowBlur = 0;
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
    <div className="imp">
      <div className="imp-controls">
        <label>
          <input type="checkbox" checked={flashOn} onChange={(e) => setFlashOn(e.target.checked)} /> Impact flash (invert)
        </label>
        <div className="imp-transport">
          <button type="button" aria-label="Previous" onClick={() => setFrame((f) => Math.max(0, f - 1))}>‹</button>
          <span>Frame {frame} / {TOTAL - 1}</span>
          <button type="button" aria-label="Next" onClick={() => setFrame((f) => Math.min(TOTAL - 1, f + 1))}>›</button>
          <button type="button" className="play" onClick={play}>Play strike</button>
        </div>
      </div>
      <canvas ref={canvasRef} className="imp-stage" aria-label="Impact frame animation" />
      <div className="imp-film-wrap">
        <canvas ref={stripRef} className="imp-film" role="slider" aria-valuenow={frame} aria-valuemin={0} aria-valuemax={TOTAL - 1} aria-label="Frame strip" />
      </div>
      <p className="imp-caption">
        {frame === IMPACT ? "Impact frame — scrub the strip; frame 14 is the flash." : "Speed lines, smear, then the held flash frame."}
      </p>
      <style>{`
        .imp { display: flex; flex-direction: column; gap: 0.55rem; }
        .imp-controls { display: flex; flex-wrap: wrap; gap: 0.65rem; align-items: center; padding: 0.65rem 0.85rem; background: rgba(0,0,0,0.45); border-radius: 12px; border: 1px solid rgba(255,255,255,0.12); }
        .imp-transport { display: flex; gap: 0.35rem; align-items: center; flex-wrap: wrap; }
        .imp-transport button { font: inherit; padding: 0.35rem 0.65rem; border-radius: 8px; border: 1px solid rgba(255,255,255,0.15); background: rgba(255,255,255,0.06); color: inherit; cursor: pointer; }
        .imp-transport .play { font-weight: 700; }
        .imp-stage { width: 100%; height: min(46vw, 400px); min-height: 280px; border-radius: 18px; border: 2px solid rgba(255,255,255,0.15); box-shadow: 0 28px 80px rgba(0,0,0,0.55); }
        .imp-film-wrap { overflow-x: auto; padding: 8px; background: linear-gradient(180deg,#222,#0a0a0a); border-radius: 12px; border: 1px solid #444; }
        .imp-film { display: block; height: 44px; width: 100%; max-width: 100%; }
        .imp-caption { margin: 0; font-size: 0.88rem; opacity: 0.85; }
      `}</style>
    </div>
  );
}