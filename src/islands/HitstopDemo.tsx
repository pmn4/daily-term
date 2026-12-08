import { useCallback, useEffect, useRef, useState } from "react";
import gsap from "gsap";
import { useReducedMotion } from "motion/react";
import { demoChromeCss } from "./demo-chrome";

type Palette = { gi: string; giDark: string; belt: string; skin: string; glove: string };

/** Crafted fighter silhouette — not just stacked rects. ~Nas (probably) */
function drawFighter(
  ctx: CanvasRenderingContext2D,
  palette: Palette,
  pose: number,
  face: number,
  punchExtend: number
) {
  ctx.save();
  ctx.scale(face, 1);
  const lean = pose * 0.22;
  ctx.rotate(lean);

  // Legs
  ctx.fillStyle = "#0c0c10";
  ctx.beginPath();
  ctx.moveTo(-14, 18);
  ctx.lineTo(-20, 58);
  ctx.lineTo(-4, 58);
  ctx.lineTo(-6, 18);
  ctx.closePath();
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(8, 18);
  ctx.lineTo(4, 58);
  ctx.lineTo(22, 58);
  ctx.lineTo(16, 18);
  ctx.closePath();
  ctx.fill();

  // Gi torso
  const gi = ctx.createLinearGradient(0, -38, 0, 22);
  gi.addColorStop(0, palette.gi);
  gi.addColorStop(1, palette.giDark);
  ctx.fillStyle = gi;
  ctx.beginPath();
  ctx.moveTo(-28, -36);
  ctx.quadraticCurveTo(0, -28, 28, -36);
  ctx.lineTo(24, 16);
  ctx.lineTo(-24, 16);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = palette.belt;
  ctx.fillRect(-26, 4, 52, 9);

  // Head + band
  ctx.fillStyle = palette.skin;
  ctx.beginPath();
  ctx.ellipse(0, -46, 15, 17, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = palette.giDark;
  ctx.fillRect(-16, -58, 32, 8);

  // Guard arm
  ctx.fillStyle = palette.glove;
  ctx.beginPath();
  ctx.ellipse(face > 0 ? -22 : 22, -8, 14, 18, lean * 0.5, 0, Math.PI * 2);
  ctx.fill();

  // Punch arm
  const ext = punchExtend;
  ctx.save();
  ctx.translate(18, -10);
  ctx.rotate(-0.35 + pose * 0.9);
  ctx.fillStyle = palette.glove;
  ctx.beginPath();
  ctx.moveTo(0, -10);
  ctx.lineTo(38 + ext, -10);
  ctx.quadraticCurveTo(46 + ext, -10, 46 + ext, -2);
  ctx.lineTo(46 + ext, 12);
  ctx.quadraticCurveTo(46 + ext, 18, 40 + ext, 18);
  ctx.lineTo(0, 18);
  ctx.quadraticCurveTo(-6, 18, -6, 12);
  ctx.lineTo(-6, -2);
  ctx.quadraticCurveTo(-6, -10, 0, -10);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = "#fff";
  ctx.beginPath();
  ctx.arc(40 + ext, 1, 11, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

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
  const layoutRef = useRef({ stacked: false });
  const [frames, setFrames] = useState(12);
  const reduced = useReducedMotion();
  const state = useRef({ phase: 0, freezeR: 0, shake: 0 });

  const paint = useCallback(() => {
    const c = canvasRef.current;
    if (!c) return;
    const ctx = c.getContext("2d");
    if (!ctx) return;
    const w = c.clientWidth;
    const h = c.clientHeight;
    const st = state.current;
    ctx.clearRect(0, 0, w, h);

    const lane = (ox: number, oy: number, ww: number, hh: number, label: string, stopF: number) => {
      const sh = (Math.random() - 0.5) * (label.startsWith("0") ? 0 : st.shake);
      ctx.save();
      ctx.translate(ox + sh, oy + sh);

      const bg = ctx.createRadialGradient(ww / 2, hh, 20, ww / 2, 0, hh);
      bg.addColorStop(0, "#4a1020");
      bg.addColorStop(1, "#0a0206");
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, ww, hh);
      ctx.strokeStyle = "rgba(255,80,120,0.25)";
      ctx.strokeRect(1, 1, ww - 2, hh - 2);

      ctx.fillStyle = "#fda4af";
      ctx.font = "bold 12px ui-monospace, monospace";
      ctx.fillText(label, 10, 22);

      const pad = 12;
      const innerW = ww - pad * 2;
      const innerH = hh - pad * 2 - 20;
      const scale = Math.min(innerW / 260, innerH / 150, 1.15);
      ctx.save();
      ctx.translate(pad + innerW / 2, pad + 20 + innerH * 0.78);
      ctx.scale(scale, scale);

      const hit = st.phase > 0.4 && st.phase < 0.52;
      const frozen = stopF > 0 && st.freezeR > 0;
      const p = frozen ? 0.46 : st.phase;
      const hx = -70 + p * 75;
      const ex = 72;
      const punch = p > 0.35 ? (p - 0.35) * 90 : 0;

      ctx.save();
      ctx.translate(hx, 0);
      drawFighter(
        ctx,
        { gi: "#e11d48", giDark: "#9f1239", belt: "#fecdd3", skin: "#ffe4e6", glove: "#fb7185" },
        p,
        1,
        punch
      );
      ctx.restore();

      ctx.save();
      ctx.translate(ex, 0);
      drawFighter(
        ctx,
        { gi: "#334155", giDark: "#1e293b", belt: "#64748b", skin: "#e2e8f0", glove: "#94a3b8" },
        hit ? 0.1 : 0,
        -1,
        0
      );
      ctx.restore();

      if (hit || frozen) drawImpact(ctx, (hx + ex) / 2, -42, hit ? 1 : 0.4);
      ctx.restore();
      ctx.restore();
    };

    const stacked = layoutRef.current.stacked;
    const gap = 10;

    if (!reduced) {
      if (stacked) {
        const laneH = (h - gap) / 2;
        lane(0, 0, w, laneH, "0 FRAMES", 0);
        ctx.fillStyle = "rgba(0,0,0,0.65)";
        ctx.fillRect(w / 2 - 22, laneH + 2, 44, gap - 4);
        ctx.fillStyle = "#fb7185";
        ctx.font = "bold 12px system-ui, sans-serif";
        ctx.textAlign = "center";
        ctx.fillText("VS", w / 2, laneH + gap / 2 + 4);
        ctx.textAlign = "left";
        lane(0, laneH + gap, w, laneH, `${frames} FRAMES`, frames);
      } else {
        const half = (w - gap) / 2;
        lane(0, 0, half, h, "0 FRAMES", 0);
        ctx.fillStyle = "#1a0610";
        ctx.fillRect(half, 0, gap, h);
        ctx.fillStyle = "#fb7185";
        ctx.font = "bold 11px system-ui, sans-serif";
        ctx.textAlign = "center";
        ctx.fillText("VS", half + gap / 2, h / 2 + 4);
        ctx.textAlign = "left";
        lane(half + gap, 0, half, h, `${frames} FRAMES`, frames);
      }
    } else {
      lane(0, 0, w, h, `${frames} FRAMES`, frames);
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
      layoutRef.current.stacked = r.width < 560;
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
    <div className="dt-demo-root hs" ref={wrapRef}>
      <div className="hs-controls">
        <label className="hs-label">
          Hitstop frames: <strong>{frames}</strong>
          <input
            type="range"
            min={0}
            max={20}
            value={frames}
            onChange={(e) => setFrames(+e.target.value)}
            aria-label="Hitstop frame count"
          />
        </label>
        <p className="hs-tip">Live A/B: top/left lane never freezes; bottom/right holds contact.</p>
      </div>
      <canvas ref={canvasRef} className="hs-canvas" aria-label="Hitstop comparison demo" />
      <style>{demoChromeCss}{`
        .hs { display: flex; flex-direction: column; gap: 0.55rem; --demo-accent: #f43f5e; }
        .hs-controls { padding: 0.7rem 1rem; border-radius: 14px; background: rgba(0,0,0,0.5); border: 1px solid rgba(251,113,133,0.35); }
        .hs-label { display: block; font-size: 0.9rem; }
        .hs-tip { margin: 0.4rem 0 0; font-size: 0.82rem; opacity: 0.8; }
        .hs-canvas { width: 100%; max-width: 100%; height: min(46vw, 400px); min-height: 280px; border-radius: 20px; border: 3px solid rgba(244,63,94,0.45); box-shadow: 0 28px 80px rgba(190,24,93,0.35); }
        @media (max-width: 559px) {
          .hs-canvas { height: min(92vw, 520px); min-height: 360px; }
        }
      `}</style>
    </div>
  );
}