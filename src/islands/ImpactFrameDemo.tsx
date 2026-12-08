import { useEffect, useRef, useState } from "react";
import gsap from "gsap";
import { useReducedMotion } from "motion/react";

const TOTAL = 20;
const IMPACT = 12;

export default function ImpactFrameDemo() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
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
      c.width = r.width * dpr;
      c.height = r.height * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    addEventListener("resize", resize);

    const draw = () => {
      const w = c.clientWidth;
      const h = c.clientHeight;
      ctx.save();
      if (flash) {
        ctx.filter = "invert(1) contrast(1.25)";
      }
      ctx.clearRect(0, 0, w, h);
      const bg = ctx.createRadialGradient(w / 2, h * 0.55, 20, w / 2, h * 0.55, w * 0.7);
      bg.addColorStop(0, "#1a1f2e");
      bg.addColorStop(1, "#030305");
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, w, h);

      // speed lines
      const swing = frame / IMPACT;
      if (frame <= IMPACT + 2 && !reduced) {
        ctx.strokeStyle = `rgba(255,255,255,${0.08 + swing * 0.12})`;
        for (let i = 0; i < 18; i++) {
          const y = (h / 18) * i;
          ctx.beginPath();
          ctx.moveTo(w * 0.1, y);
          ctx.lineTo(w * (0.55 + swing * 0.2), y + 8);
          ctx.stroke();
        }
      }

      const cx = w * 0.42 + Math.min(frame, IMPACT) * 6;
      const cy = h * 0.55;
      const slash = frame < IMPACT ? -0.8 + frame * 0.15 : 0.9 - (frame - IMPACT) * 0.08;

      // smear
      if (frame === IMPACT - 1 || frame === IMPACT) {
        ctx.globalAlpha = 0.35;
        ctx.translate(18, 0);
      }

      // ink fighter silhouette
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(slash);
      ctx.fillStyle = "#0a0a0a";
      ctx.strokeStyle = "#f8fafc";
      ctx.lineWidth = frame === IMPACT ? 3 : 1.5;
      ctx.beginPath();
      ctx.moveTo(-20, 40);
      ctx.lineTo(-25, 90);
      ctx.lineTo(10, 90);
      ctx.lineTo(15, 35);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      // blade
      ctx.fillStyle = frame === IMPACT ? "#ffffff" : "#cbd5e1";
      ctx.beginPath();
      ctx.moveTo(10, 10);
      ctx.lineTo(90, -30);
      ctx.lineTo(95, -20);
      ctx.lineTo(20, 25);
      ctx.closePath();
      ctx.fill();
      if (frame === IMPACT) {
        ctx.shadowColor = "#fff";
        ctx.shadowBlur = 30;
        ctx.fill();
        ctx.shadowBlur = 0;
      }
      ctx.restore();
      ctx.globalAlpha = 1;

      if (frame === IMPACT) {
        ctx.fillStyle = "rgba(255,255,255,0.15)";
        ctx.fillRect(0, 0, w, h);
      }

      ctx.restore();
    };

    draw();
  }, [frame, flash, reduced]);

  const play = () => {
    if (reduced) {
      setFrame(IMPACT);
      return;
    }
    const tl = gsap.timeline();
    setFrame(0);
    for (let i = 1; i <= IMPACT + 3; i++) {
      tl.add(() => setFrame(i));
      tl.to({}, { duration: i === IMPACT ? 0.1 : 0.04 });
    }
  };

  return (
    <div className="imp">
      <div className="imp-controls">
        <label>
          <input type="checkbox" checked={flashOn} onChange={(e) => setFlashOn(e.target.checked)} /> Impact flash
        </label>
        <div className="imp-transport">
          <button type="button" aria-label="Prev" onClick={() => setFrame((f) => Math.max(0, f - 1))}>‹</button>
          <span>Frame {frame}</span>
          <button type="button" aria-label="Next" onClick={() => setFrame((f) => Math.min(TOTAL - 1, f + 1))}>›</button>
          <button type="button" className="play" onClick={play}>Play strike</button>
        </div>
      </div>
      <canvas ref={canvasRef} className={`imp-stage ${flash ? "imp-stage-flash" : ""}`} aria-label="Impact frame animation" />
      <div className="imp-film" role="slider" aria-valuenow={frame} aria-valuemin={0} aria-valuemax={TOTAL - 1}>
        {Array.from({ length: TOTAL }).map((_, i) => (
          <button
            key={i}
            type="button"
            className={`cell ${i === frame ? "cur" : ""} ${i === IMPACT ? "hit" : ""}`}
            onClick={() => setFrame(i)}
            aria-label={`Frame ${i}`}
          />
        ))}
      </div>
      <style>{`
        .imp { display: flex; flex-direction: column; gap: 0.55rem; }
        .imp-controls { display: flex; flex-wrap: wrap; gap: 0.65rem; align-items: center; padding: 0.65rem 0.85rem; background: rgba(0,0,0,0.4); border-radius: 12px; border: 1px solid rgba(255,255,255,0.1); }
        .imp-transport { display: flex; gap: 0.35rem; align-items: center; flex-wrap: wrap; }
        .imp-transport button { font: inherit; padding: 0.35rem 0.6rem; border-radius: 8px; border: 1px solid rgba(255,255,255,0.15); background: rgba(255,255,255,0.06); color: inherit; cursor: pointer; }
        .imp-transport .play { font-weight: 700; padding: 0.35rem 0.85rem; }
        .imp-stage { width: 100%; height: min(48vw, 340px); border-radius: 16px; border: 2px solid rgba(255,255,255,0.12); box-shadow: 0 24px 70px rgba(0,0,0,0.5); transition: filter 0.06s linear; }
        .imp-stage-flash { filter: invert(1) contrast(1.2); }
        .imp-film { display: flex; gap: 3px; padding: 8px 10px; background: linear-gradient(180deg,#1a1a1a,#0a0a0a); border-radius: 10px; border: 1px solid #333; overflow-x: auto; }
        .imp-film::before, .imp-film::after { content: ''; flex: 0 0 6px; background: repeating-linear-gradient(180deg,#444 0 4px,transparent 4px 8px); border-radius: 2px; }
        .imp-film .cell { flex: 0 0 28px; height: 40px; border: 1px solid #444; border-radius: 3px; background: #111; cursor: pointer; padding: 0; }
        .imp-film .cell.hit { background: linear-gradient(180deg,#fff,#94a3b8); box-shadow: 0 0 12px rgba(255,255,255,0.6); }
        .imp-film .cell.cur { outline: 2px solid #38bdf8; outline-offset: 1px; }
        @media (prefers-reduced-motion: reduce) { .imp-stage-flash { filter: none; } .imp-film .cell.hit { background: #38bdf8; } }
      `}</style>
    </div>
  );
}