import { useCallback, useEffect, useRef, useState } from "react";
import gsap from "gsap";
import { useReducedMotion } from "motion/react";

const FPS = 60;

function drawFighter(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  color: string,
  accent: string,
  pose: number,
  facing: number
) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(facing, 1);
  const lean = pose * 0.12;
  ctx.rotate(lean);
  // legs
  ctx.fillStyle = "#1e1e1e";
  ctx.fillRect(-18, 20, 14, 36);
  ctx.fillRect(4, 20, 14, 36);
  // torso
  const grad = ctx.createLinearGradient(0, -30, 0, 25);
  grad.addColorStop(0, accent);
  grad.addColorStop(1, color);
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.moveTo(-12, -35);
  ctx.lineTo(12, -35);
  ctx.quadraticCurveTo(22, -35, 22, -25);
  ctx.lineTo(22, 20);
  ctx.quadraticCurveTo(22, 30, 10, 30);
  ctx.lineTo(-10, 30);
  ctx.quadraticCurveTo(-22, 30, -22, 20);
  ctx.lineTo(-22, -25);
  ctx.quadraticCurveTo(-22, -35, -12, -35);
  ctx.closePath();
  ctx.fill();
  // head
  ctx.fillStyle = "#fcd9bd";
  ctx.beginPath();
  ctx.arc(0, -48, 16, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#1a1a1a";
  ctx.fillRect(-8, -52, 6, 4);
  ctx.fillRect(2, -52, 6, 4);
  // fist extension
  ctx.fillStyle = accent;
  ctx.fillRect(18 + pose * 30, -10, 28 + pose * 20, 18);
  ctx.restore();
}

function drawSparks(ctx: CanvasRenderingContext2D, x: number, y: number, t: number, on: boolean) {
  if (!on) return;
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2 + t;
    const r = 20 + (i % 3) * 12;
    ctx.fillStyle = i % 2 === 0 ? "#fff" : "#fda4af";
    ctx.beginPath();
    ctx.arc(x + Math.cos(a) * r, y + Math.sin(a) * r * 0.6, 2 + (i % 2), 0, Math.PI * 2);
    ctx.fill();
  }
}

export default function HitstopDemo() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [frames, setFrames] = useState(10);
  const [mode, setMode] = useState<"compare" | "solo">("compare");
  const reduced = useReducedMotion();
  const animRef = useRef({ phase: 0, freezeRight: 0, spark: 0, shake: 0 });

  const paint = useCallback(() => {
    const c = canvasRef.current;
    if (!c) return;
    const ctx = c.getContext("2d");
    if (!ctx) return;
    const w = c.clientWidth;
    const h = c.clientHeight;
    const a = animRef.current;
    ctx.clearRect(0, 0, w, h);

    const drawArena = (ox: number, ww: number, label: string, stopFrames: number) => {
      const sh = (Math.random() - 0.5) * a.shake;
      ctx.save();
      ctx.translate(ox + sh, sh);
      const bg = ctx.createLinearGradient(0, 0, 0, h);
      bg.addColorStop(0, "#3b0f1f");
      bg.addColorStop(1, "#0a0306");
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, ww, h);
      ctx.strokeStyle = "rgba(255,255,255,0.08)";
      ctx.strokeRect(0.5, 0.5, ww - 1, h - 1);
      ctx.fillStyle = "rgba(255,255,255,0.5)";
      ctx.font = "bold 11px ui-monospace,monospace";
      ctx.fillText(label, 12, 22);
      const floor = h * 0.78;
      ctx.fillStyle = "rgba(0,0,0,0.35)";
      ctx.fillRect(0, floor, ww, h - floor);

      const hit = a.phase > 0.42 && a.phase < 0.52;
      const frozen = stopFrames > 0 && a.freezeRight > 0 && !label.startsWith("0");
      const p = frozen ? 0.46 : a.phase;
      const heroX = ww * (0.22 + p * 0.38);
      const foeX = ww * 0.72;
      drawFighter(ctx, heroX, floor - 10, "#be123c", "#fb7185", p < 0.45 ? p * 2 : 1, 1);
      drawFighter(ctx, foeX, floor - 10, "#334155", "#64748b", hit ? 0.15 : 0, -1);
      if (hit) drawSparks(ctx, (heroX + foeX) / 2, floor - 40, a.spark, true);
      ctx.restore();
    };

    if (mode === "compare" && !reduced) {
      const half = w / 2 - 4;
      drawArena(0, half, `0 frames`, 0);
      drawArena(half + 8, half, `${frames} frames`, frames);
      ctx.fillStyle = "rgba(0,0,0,0.5)";
      ctx.fillRect(half - 1, 0, 10, h);
      ctx.fillStyle = "#fda4af";
      ctx.font = "bold 10px system-ui";
      ctx.fillText("VS", half - 6, h / 2);
    } else {
      drawArena(0, w, `${frames} frames hitstop`, frames);
    }
  }, [frames, mode, reduced]);

  useEffect(() => {
    const c = canvasRef.current;
    if (!c) return;
    const dpr = Math.min(devicePixelRatio || 1, 2);
    const resize = () => {
      const r = c.getBoundingClientRect();
      c.width = r.width * dpr;
      c.height = r.height * dpr;
      const ctx = c.getContext("2d");
      ctx?.setTransform(dpr, 0, 0, dpr, 0, 0);
      paint();
    };
    resize();
    addEventListener("resize", resize);
    let raf = 0;
    const tick = () => {
      const a = animRef.current;
      const prev = a.phase;
      a.phase += 0.008;
      if (a.phase > 1) a.phase = 0;
      if (prev < 0.43 && a.phase >= 0.43 && frames > 0 && !reduced) {
        a.freezeRight = frames;
        a.shake = 14;
      }
      if (a.freezeRight > 0) a.freezeRight -= 1;
      if (a.shake > 0) a.shake *= 0.88;
      a.spark += 0.2;
      paint();
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [frames, paint, reduced]);

  const strike = () => {
    animRef.current.phase = 0.32;
    animRef.current.freezeRight = 0;
    gsap.fromTo(
      canvasRef.current,
      { filter: "brightness(1)" },
      { filter: "brightness(1.35)", duration: 0.06, yoyo: true, repeat: 1 }
    );
  };

  return (
    <div className="hs">
      <div className="hs-bar">
        <label>
          Hitstop <strong>{frames}</strong>f
          <input type="range" min={0} max={18} value={frames} onChange={(e) => setFrames(+e.target.value)} />
        </label>
        <div className="hs-modes">
          <button type="button" className={mode === "compare" ? "active" : ""} onClick={() => setMode("compare")}>
            Compare 0 vs N
          </button>
          <button type="button" onClick={strike}>
            Strike!
          </button>
        </div>
      </div>
      <canvas ref={canvasRef} className="hs-canvas" aria-label="Hitstop fighters comparison" />
      <p className="hs-hint">{reduced ? "Reduced motion: single lane." : "Left: no freeze · Right: frozen contact — feel the weight."}</p>
      <style>{`
        .hs { display: flex; flex-direction: column; gap: 0.6rem; }
        .hs-bar { display: grid; gap: 0.5rem; padding: 0.75rem 1rem; border-radius: 14px; background: rgba(0,0,0,0.45); border: 1px solid rgba(251,113,133,0.3); }
        .hs-bar input { width: 100%; accent-color: #f43f5e; }
        .hs-modes { display: flex; flex-wrap: wrap; gap: 0.5rem; }
        .hs-modes button { font: inherit; font-weight: 800; padding: 0.45rem 0.85rem; border-radius: 10px; border: none; cursor: pointer; background: linear-gradient(180deg,#fb7185,#e11d48); color: #fff; }
        .hs-modes button:first-child { background: rgba(255,255,255,0.08); border: 1px solid rgba(255,255,255,0.15); color: #fecdd3; }
        .hs-modes button.active { border-color: #fda4af; box-shadow: 0 0 20px rgba(244,63,94,0.35); }
        .hs-canvas { width: 100%; height: min(50vw, 360px); border-radius: 18px; border: 3px solid rgba(244,63,94,0.35); box-shadow: 0 20px 60px rgba(190,24,93,0.25); }
        .hs-hint { margin: 0; font-size: 0.82rem; opacity: 0.75; }
      `}</style>
    </div>
  );
}