import { useCallback, useEffect, useRef, useState } from "react";
import gsap from "gsap";
import { useReducedMotion } from "motion/react";

function drawFighter(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  palette: { body: string; trim: string; skin: string },
  pose: number,
  face: number
) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(face, 1);
  ctx.rotate(pose * 0.15);
  const punch = pose > 0.35 ? (pose - 0.35) * 120 : 0;
  ctx.fillStyle = "#111";
  ctx.fillRect(-16, 28, 12, 34);
  ctx.fillRect(4, 28, 12, 34);
  const g = ctx.createLinearGradient(0, -40, 0, 30);
  g.addColorStop(0, palette.trim);
  g.addColorStop(1, palette.body);
  ctx.fillStyle = g;
  ctx.fillRect(-26, -42, 52, 72);
  ctx.fillStyle = palette.trim;
  ctx.fillRect(-26, -42, 52, 12);
  ctx.fillStyle = palette.skin;
  ctx.beginPath();
  ctx.arc(0, -54, 18, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#111";
  ctx.fillRect(-7, -58, 5, 5);
  ctx.fillRect(2, -58, 5, 5);
  ctx.fillStyle = palette.trim;
  ctx.fillRect(22 + punch * 0.4, -18, 36 + punch, 22);
  ctx.fillStyle = "#fff";
  ctx.fillRect(50 + punch, -12, 14, 10);
  ctx.restore();
}

function drawImpact(ctx: CanvasRenderingContext2D, x: number, y: number, power: number) {
  if (power <= 0) return;
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    const r = 18 + power * 40;
    ctx.strokeStyle = i % 2 ? "rgba(255,255,255,0.9)" : "rgba(251,113,133,0.85)";
    ctx.lineWidth = 2 + (i % 3);
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r * 0.55);
    ctx.stroke();
  }
  ctx.fillStyle = "rgba(255,255,255,0.85)";
  ctx.beginPath();
  ctx.arc(x, y, 8 + power * 20, 0, Math.PI * 2);
  ctx.fill();
}

export default function HitstopDemo() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const [frames, setFrames] = useState(12);
  const reduced = useReducedMotion();
  const state = useRef({ phase: 0, freezeR: 0, shake: 0, spark: 0 });

  const paint = useCallback(() => {
    const c = canvasRef.current;
    if (!c) return;
    const ctx = c.getContext("2d");
    if (!ctx) return;
    const w = c.clientWidth;
    const h = c.clientHeight;
    const st = state.current;
    ctx.clearRect(0, 0, w, h);

    const lane = (ox: number, ww: number, label: string, stopF: number) => {
      const sh = (Math.random() - 0.5) * (label.includes("0") ? 0 : st.shake);
      ctx.save();
      ctx.translate(ox + sh, sh);
      const bg = ctx.createRadialGradient(ww / 2, h, 20, ww / 2, 0, h);
      bg.addColorStop(0, "#4a1020");
      bg.addColorStop(1, "#0a0206");
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, ww, h);
      ctx.strokeStyle = "rgba(255,80,120,0.25)";
      ctx.strokeRect(1, 1, ww - 2, h - 2);
      ctx.fillStyle = "#fda4af";
      ctx.font = "bold 12px ui-monospace,monospace";
      ctx.fillText(label, 10, 24);

      const floor = h * 0.8;
      const hit = st.phase > 0.4 && st.phase < 0.52;
      const frozen = stopF > 0 && st.freezeR > 0;
      const p = frozen ? 0.46 : st.phase;
      const hx = ww * (0.2 + p * 0.38);
      const ex = ww * 0.72;
      drawFighter(ctx, hx, floor - 8, { body: "#be123c", trim: "#fb7185", skin: "#fecdd3" }, p, 1);
      drawFighter(ctx, ex, floor - 8, { body: "#1e293b", trim: "#64748b", skin: "#cbd5e1" }, hit ? 0.08 : 0, -1);
      if (hit || frozen) drawImpact(ctx, (hx + ex) / 2, floor - 55, hit ? 1 : 0.4);
      ctx.restore();
    };

    if (!reduced) {
      const half = (w - 12) / 2;
      lane(0, half, "0 FRAMES", 0);
      ctx.fillStyle = "#000";
      ctx.fillRect(half, 0, 12, h);
      ctx.fillStyle = "#fb7185";
      ctx.font = "bold 11px system-ui";
      ctx.fillText("VS", half + 2, h / 2);
      lane(half + 12, half, `${frames} FRAMES`, frames);
    } else {
      lane(0, w, `${frames} FRAMES`, frames);
    }
  }, [frames, reduced]);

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
      paint();
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(c);
    let raf = 0;
    const tick = () => {
      const st = state.current;
      const prev = st.phase;
      st.phase += 0.0075;
      if (st.phase > 1) st.phase = 0;
      if (prev < 0.41 && st.phase >= 0.41 && frames > 0 && !reduced) {
        st.freezeR = frames;
        st.shake = 16;
        gsap.fromTo(wrapRef.current, { scale: 1 }, { scale: 1.02, duration: 0.05, yoyo: true, repeat: 1 });
      }
      if (st.freezeR > 0) st.freezeR -= 1;
      if (st.shake > 0) st.shake *= 0.86;
      paint();
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
    };
  }, [frames, paint, reduced]);

  return (
    <div className="hs" ref={wrapRef}>
      <div className="hs-controls">
        <label>
          Hitstop frames: <strong>{frames}</strong>
          <input type="range" min={0} max={20} value={frames} onChange={(e) => setFrames(+e.target.value)} />
        </label>
        <p className="hs-tip">Live A/B: left lane never freezes; right holds contact.</p>
      </div>
      <canvas ref={canvasRef} className="hs-canvas" aria-label="Hitstop comparison demo" />
      <style>{`
        .hs { display: flex; flex-direction: column; gap: 0.55rem; }
        .hs-controls { padding: 0.7rem 1rem; border-radius: 14px; background: rgba(0,0,0,0.5); border: 1px solid rgba(251,113,133,0.35); }
        .hs-controls input { width: 100%; accent-color: #f43f5e; display: block; margin-top: 0.35rem; }
        .hs-tip { margin: 0.4rem 0 0; font-size: 0.82rem; opacity: 0.8; }
        .hs-canvas { width: 100%; height: min(46vw, 400px); min-height: 280px; border-radius: 20px; border: 3px solid rgba(244,63,94,0.45); box-shadow: 0 28px 80px rgba(190,24,93,0.35); }
      `}</style>
    </div>
  );
}