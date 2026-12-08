import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";

const COYOTE_MS = 140;
const LEDGE_FRAC = 0.7;

export default function CoyoteTimeDemo() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const [on, setOn] = useState(true);
  const [toast, setToast] = useState<string | null>(null);
  const reduced = useReducedMotion();
  const sim = useRef({
    keys: { l: false, r: false, j: false },
    px: 96,
    py: 0,
    vx: 0,
    vy: 0,
    onGround: true,
    grace: 0,
    trail: [] as { x: number; y: number; a: number }[],
    shake: 0,
    jumped: false,
    floor: 200,
    ledgeR: 300,
  });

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
      const s = sim.current;
      s.floor = r.height * LEDGE_FRAC;
      s.ledgeR = r.width * 0.56;
      s.py = s.floor - 34;
      s.px = Math.min(s.px, s.ledgeR - 20);
    };
    resize();
    const ro = new ResizeObserver(() => resize());
    ro.observe(c);
    addEventListener("resize", resize);

    const key = (e: KeyboardEvent, down: boolean) => {
      const k = e.key.toLowerCase();
      if (k === "a" || k === "arrowleft") sim.current.keys.l = down;
      if (k === "d" || k === "arrowright") sim.current.keys.r = down;
      if (k === " " || k === "w" || k === "arrowup") {
        sim.current.keys.j = down;
        if (down) e.preventDefault();
      }
    };
    addEventListener("keydown", (e) => key(e, true));
    addEventListener("keyup", (e) => key(e, false));

    const drawChar = (ctx: CanvasRenderingContext2D, x: number, y: number, squash: number, facing: number) => {
      const h = 34 * squash;
      ctx.save();
      ctx.translate(x, y);
      ctx.scale(facing, 1);
      ctx.fillStyle = "#38bdf8";
      ctx.fillRect(-11, -h, 22, h * 0.55);
      ctx.fillStyle = "#0ea5e9";
      ctx.fillRect(-9, -h + 4, 18, h * 0.32);
      ctx.fillStyle = "#fef08a";
      ctx.fillRect(-8, -h - 10, 16, 11);
      ctx.fillStyle = "#1e293b";
      ctx.fillRect(-5, -h - 7, 4, 4);
      ctx.fillRect(2, -h - 7, 4, 4);
      ctx.fillStyle = "#f97316";
      ctx.fillRect(-6, -h * 0.32, 5, 7);
      ctx.fillRect(2, -h * 0.32, 5, 7);
      ctx.restore();
    };

    let id = 0;
    const loop = () => {
      const s = sim.current;
      const w = c.clientWidth;
      const h = c.clientHeight;
      if (w < 2) {
        id = requestAnimationFrame(loop);
        return;
      }
      const coyoteMs = on ? COYOTE_MS : 0;
      const floor = s.floor;
      const ledgeL = w * 0.06;
      const ledgeR = s.ledgeR;

      if (s.keys.l) s.vx = -2.4;
      else if (s.keys.r) s.vx = 2.4;
      else s.vx *= 0.82;

      const was = s.onGround;
      s.px += s.vx;
      s.vy += 0.32;
      s.py += s.vy;

      const feet = s.py + 4;
      const onLedge = feet >= floor - 1 && s.px >= ledgeL && s.px <= ledgeR;
      if (onLedge) {
        s.py = floor - 34;
        s.vy = 0;
        s.onGround = true;
        s.jumped = false;
        if (coyoteMs) s.grace = coyoteMs;
      } else {
        s.onGround = false;
      }
      if (was && !s.onGround && coyoteMs) s.grace = coyoteMs;
      s.grace = Math.max(0, s.grace - 16);

      if (s.keys.j && !s.jumped && (s.onGround || s.grace > 0)) {
        s.vy = -7.8;
        s.onGround = false;
        s.jumped = true;
        s.shake = reduced ? 0 : 5;
        const coyoteJump = !was && on && coyoteMs > 0;
        if (!on && !was && !onLedge) setToast("Too late — coyote off");
        else setToast(coyoteJump ? "Coyote save!" : "Jump");
        window.setTimeout(() => setToast(null), 1000);
        s.grace = 0;
      }
      if (!s.keys.j) s.jumped = false;

      if (!s.onGround && Math.abs(s.vx) > 0.1) {
        s.trail.push({ x: s.px, y: s.py, a: 0.55 });
      }
      s.trail = s.trail.map((p) => ({ ...p, a: p.a - 0.03 })).filter((p) => p.a > 0).slice(-14);

      s.px = Math.max(ledgeL, Math.min(w - 20, s.px));
      if (s.py > h - 10) {
        s.py = floor - 34;
        s.vy = 0;
        s.px = ledgeL + 30;
      }

      const sx = (Math.random() - 0.5) * s.shake;
      const sy = (Math.random() - 0.5) * s.shake;
      if (s.shake > 0) s.shake *= 0.86;
      ctx.save();
      ctx.translate(sx, sy);
      ctx.clearRect(0, 0, w, h);
      const g = ctx.createLinearGradient(0, 0, 0, h);
      g.addColorStop(0, "#1e3a5f");
      g.addColorStop(0.5, "#0f2744");
      g.addColorStop(1, "#081018");
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = "rgba(255,255,255,0.45)";
      for (let i = 0; i < 28; i++) ctx.fillRect((i * 97) % w, (i * 53) % (floor * 0.65), 2, 2);
      ctx.fillStyle = "#1a3348";
      ctx.beginPath();
      ctx.moveTo(ledgeR, floor);
      ctx.lineTo(ledgeR + 80, floor - 45);
      ctx.lineTo(w, floor);
      ctx.fill();
      ctx.fillStyle = "#3d2f1f";
      ctx.fillRect(0, floor, ledgeR, h - floor);
      ctx.fillStyle = "#4ade80";
      for (let i = 0; i < ledgeR; i += 12) ctx.fillRect(i, floor - 5, 9, 5);
      if (on && s.grace > 0 && !s.onGround && !reduced) {
        ctx.strokeStyle = `rgba(251,191,36,${0.4 + (s.grace / coyoteMs) * 0.5})`;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(s.px, floor - 6, 32, Math.PI * 1.05, Math.PI * 1.95);
        ctx.stroke();
        ctx.fillStyle = "#fbbf24";
        ctx.font = "bold 11px ui-monospace,monospace";
        ctx.fillText(`${Math.ceil(s.grace)}ms`, s.px - 18, floor - 44);
        for (const p of s.trail) {
          ctx.globalAlpha = p.a * 0.35;
          ctx.fillStyle = "#fbbf24";
          ctx.beginPath();
          ctx.arc(p.x, p.y + 20, 10, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.globalAlpha = 1;
      }
      const squash = s.vy < -1 ? 1.06 : s.vy > 1 ? 0.9 : 1;
      drawChar(ctx, s.px, s.py, squash, s.vx < 0 ? -1 : 1);
      ctx.fillStyle = "rgba(148,163,184,0.85)";
      ctx.font = "11px system-ui,sans-serif";
      ctx.fillText("← → move · Space jump", 10, h - 10);
      ctx.restore();
      id = requestAnimationFrame(loop);
    };
    id = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(id);
      ro.disconnect();
    };
  }, [on, reduced]);

  return (
    <div className="coyote" ref={wrapRef}>
      <button type="button" className={`coyote-pill ${on ? "is-on" : ""}`} onClick={() => setOn((v) => !v)} aria-pressed={on}>
        Coyote time {on ? "ON" : "OFF"}
      </button>
      <div className="coyote-stage">
        <canvas ref={canvasRef} className="coyote-canvas" aria-label="Coyote time platformer demo" />
        <AnimatePresence>
          {toast && (
            <motion.div className="coyote-toast" initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}>
              {toast}
            </motion.div>
          )}
        </AnimatePresence>
      </div>
      <div className="coyote-touch">
        <button type="button" onPointerDown={() => (sim.current.keys.l = true)} onPointerUp={() => (sim.current.keys.l = false)}>◀</button>
        <button type="button" className="jmp" onPointerDown={() => (sim.current.keys.j = true)} onPointerUp={() => (sim.current.keys.j = false)}>Jump</button>
        <button type="button" onPointerDown={() => (sim.current.keys.r = true)} onPointerUp={() => (sim.current.keys.r = false)}>▶</button>
      </div>
      <style>{`
        .coyote { display: flex; flex-direction: column; gap: 0.65rem; }
        .coyote-pill { align-self: flex-start; font: inherit; font-weight: 800; font-size: 0.75rem; letter-spacing: 0.08em; padding: 0.4rem 0.85rem; border-radius: 999px; border: 2px solid rgba(251,191,36,0.35); background: rgba(0,0,0,0.35); color: #fde68a; cursor: pointer; }
        .coyote-pill.is-on { background: linear-gradient(135deg,#fbbf24,#f59e0b); color: #422006; border-color: #fcd34d; box-shadow: 0 0 24px rgba(251,191,36,0.45); }
        .coyote-stage { position: relative; width: 100%; }
        .coyote-canvas { display: block; width: 100%; height: min(56vw, 380px); min-height: 220px; border-radius: 20px; border: 3px solid rgba(56,189,248,0.25); box-shadow: 0 24px 80px rgba(0,0,0,0.45); touch-action: none; }
        .coyote-toast { position: absolute; left: 50%; top: 12px; transform: translateX(-50%); background: rgba(15,23,42,0.92); border: 1px solid rgba(251,191,36,0.4); color: #fde68a; padding: 0.45rem 0.85rem; border-radius: 10px; font-weight: 700; font-size: 0.85rem; pointer-events: none; white-space: nowrap; z-index: 2; }
        .coyote-touch { display: none; gap: 0.5rem; }
        .coyote-touch button { flex: 1; padding: 0.65rem; font-weight: 800; border-radius: 12px; border: 1px solid rgba(255,255,255,0.15); background: rgba(0,0,0,0.35); color: #e2e8f0; }
        .coyote-touch .jmp { background: rgba(251,191,36,0.25); }
        @media (max-width: 768px) { .coyote-touch { display: flex; } }
      `}</style>
    </div>
  );
}