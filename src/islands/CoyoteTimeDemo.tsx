import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";

const COYOTE_MS = 140;
const GRAVITY = 0.55;
const JUMP = -10.5;
const SPEED = 4.2;
const LEDGE_TOP = 0.68;

type Phase = "idle" | "grace" | "fall" | "saved" | "missed";

export default function CoyoteTimeDemo() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [on, setOn] = useState(true);
  const [toast, setToast] = useState<string | null>(null);
  const reduced = useReducedMotion();
  const sim = useRef({
    keys: { l: false, r: false, j: false },
    x: 0.18,
    y: LEDGE_TOP,
    vx: 0,
    vy: 0,
    onGround: true,
    grace: 0,
    trail: [] as { x: number; y: number; a: number }[],
    shake: 0,
    t: 0,
    jumped: false,
  });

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

    let id = 0;
    const drawChar = (ctx: CanvasRenderingContext2D, x: number, y: number, squash: number, facing: number) => {
      const px = x;
      const py = y;
      const h = 36 * squash;
      const w = 22;
      ctx.save();
      ctx.translate(px, py);
      ctx.scale(facing, 1);
      // body — pixel runner
      ctx.fillStyle = "#38bdf8";
      ctx.fillRect(-w / 2, -h, w, h * 0.55);
      ctx.fillStyle = "#0ea5e9";
      ctx.fillRect(-w / 2 + 2, -h + 4, w - 4, h * 0.35);
      ctx.fillStyle = "#fef08a";
      ctx.fillRect(-8, -h - 10, 16, 12);
      ctx.fillStyle = "#1e293b";
      ctx.fillRect(-5, -h - 7, 4, 4);
      ctx.fillRect(2, -h - 7, 4, 4);
      ctx.fillStyle = "#f97316";
      ctx.fillRect(-6, -h * 0.35, 5, 8);
      ctx.fillRect(2, -h * 0.35, 5, 8);
      ctx.restore();
    };

    const loop = (now: number) => {
      const s = sim.current;
      const dt = 16;
      const w = c.clientWidth;
      const h = c.clientHeight;
      const floor = h * LEDGE_TOP;
      const coyoteMs = on ? COYOTE_MS : 0;

      if (s.keys.l) s.vx = -SPEED;
      else if (s.keys.r) s.vx = SPEED;
      else s.vx *= 0.8;

      const was = s.onGround;
      s.x += (s.vx * dt) / 100;
      s.vy += (GRAVITY * dt) / 18;
      s.y += (s.vy * dt) / 100;
      const onLedge = s.y * h >= floor - 2 && s.x > 0.06 && s.x < 0.52;
      if (onLedge) {
        s.y = LEDGE_TOP;
        s.vy = 0;
        s.onGround = true;
        s.jumped = false;
        s.grace = coyoteMs;
      } else {
        s.onGround = false;
      }
      if (was && !s.onGround && coyoteMs) s.grace = coyoteMs;
      s.grace = Math.max(0, s.grace - dt);

      if (s.keys.j && !s.jumped) {
        if (s.onGround || s.grace > 0) {
          s.vy = JUMP;
          s.onGround = false;
          s.jumped = true;
          s.shake = reduced ? 0 : 6;
          const coyote = !was && s.grace > 0 && on;
          setToast(coyote ? "Coyote save — jump after the ledge!" : onLedge || was ? "Clean jump" : "Late — no coyote");
          window.setTimeout(() => setToast(null), 1100);
          s.grace = 0;
          if (!on && !onLedge && !was) {
            setToast("Too late — coyote time off");
          }
        }
      }
      if (!s.keys.j) s.jumped = false;

      if (!s.onGround && (s.keys.l || s.keys.r)) {
        s.trail.push({ x: s.x * w, y: s.y * h - 20, a: 0.5 });
      }
      s.trail = s.trail.map((p) => ({ ...p, a: p.a - 0.025 })).filter((p) => p.a > 0).slice(-16);

      s.x = Math.max(0.04, Math.min(0.96, s.x));
      if (s.shake > 0) s.shake *= 0.85;

      const sx = (Math.random() - 0.5) * s.shake;
      const sy = (Math.random() - 0.5) * s.shake;
      ctx.save();
      ctx.translate(sx, sy);
      ctx.clearRect(-10, -10, w + 20, h + 20);

      // sky parallax
      const g = ctx.createLinearGradient(0, 0, 0, h);
      g.addColorStop(0, "#1e3a5f");
      g.addColorStop(0.45, "#0f2744");
      g.addColorStop(1, "#081018");
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = "rgba(255,255,255,0.4)";
      for (let i = 0; i < 30; i++) {
        ctx.fillRect((i * 137) % w, (i * 89) % (floor * 0.7), 2, 2);
      }

      // mesas
      ctx.fillStyle = "#1a3348";
      ctx.beginPath();
      ctx.moveTo(w * 0.55, floor);
      ctx.lineTo(w * 0.62, floor - 50);
      ctx.lineTo(w * 0.72, floor);
      ctx.fill();

      // ledge
      ctx.fillStyle = "#3d2f1f";
      ctx.fillRect(0, floor, w * 0.58, h - floor);
      ctx.fillStyle = "#4ade80";
      for (let i = 0; i < w * 0.58; i += 14) {
        ctx.fillRect(i, floor - 5, 10, 6);
      }
      ctx.fillStyle = "#86efac";
      ctx.fillRect(0, floor - 2, w * 0.58, 2);

      // ghost trail
      if (on && !reduced) {
        for (const p of s.trail) {
          ctx.globalAlpha = p.a * 0.35;
          ctx.fillStyle = "#fbbf24";
          ctx.beginPath();
          ctx.arc(p.x, p.y, 14, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.globalAlpha = 1;
      }

      // grace arc HUD
      if (on && s.grace > 0 && !s.onGround && !reduced) {
        const cx = s.x * w;
        const cy = floor - 8;
        const t = s.grace / coyoteMs;
        ctx.strokeStyle = `rgba(251,191,36,${0.35 + t * 0.5})`;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(cx, cy, 36, Math.PI * 1.05, Math.PI * 1.95);
        ctx.stroke();
        ctx.fillStyle = "#fbbf24";
        ctx.font = "bold 11px ui-monospace,monospace";
        ctx.fillText(`${Math.ceil(s.grace)}ms`, cx - 16, cy - 42);
      }

      const squash = s.vy < -2 ? 1.08 : s.vy > 2 ? 0.88 : 1;
      drawChar(ctx, s.x * w, s.y * h, squash, s.vx < 0 ? -1 : 1);

      ctx.fillStyle = "rgba(148,163,184,0.85)";
      ctx.font = "11px system-ui,sans-serif";
      ctx.fillText("← → move · Space jump", 10, h - 10);

      ctx.restore();
      id = requestAnimationFrame(loop);
    };
    id = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(id);
  }, [on, reduced]);

  return (
    <div className="coyote">
      <button
        type="button"
        className={`coyote-pill ${on ? "is-on" : ""}`}
        onClick={() => setOn((v) => !v)}
        aria-pressed={on}
      >
        Coyote time {on ? "ON" : "OFF"}
      </button>
      <canvas ref={canvasRef} className="coyote-canvas" aria-label="Coyote time platformer demo" />
      <div className="coyote-touch" aria-hidden="false">
        <button type="button" onPointerDown={() => (sim.current.keys.l = true)} onPointerUp={() => (sim.current.keys.l = false)}>◀</button>
        <button type="button" className="jmp" onPointerDown={() => (sim.current.keys.j = true)} onPointerUp={() => (sim.current.keys.j = false)}>Jump</button>
        <button type="button" onPointerDown={() => (sim.current.keys.r = true)} onPointerUp={() => (sim.current.keys.r = false)}>▶</button>
      </div>
      <AnimatePresence>
        {toast && (
          <motion.div className="coyote-toast" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}>
            {toast}
          </motion.div>
        )}
      </AnimatePresence>
      <style>{`
        .coyote { position: relative; display: flex; flex-direction: column; gap: 0.65rem; }
        .coyote-pill { align-self: flex-start; font: inherit; font-weight: 800; font-size: 0.75rem; letter-spacing: 0.08em; padding: 0.4rem 0.85rem; border-radius: 999px; border: 2px solid rgba(251,191,36,0.35); background: rgba(0,0,0,0.35); color: #fde68a; cursor: pointer; }
        .coyote-pill.is-on { background: linear-gradient(135deg,#fbbf24,#f59e0b); color: #422006; border-color: #fcd34d; box-shadow: 0 0 24px rgba(251,191,36,0.45); }
        .coyote-canvas { width: 100%; height: min(56vw, 380px); border-radius: 20px; border: 3px solid rgba(56,189,248,0.25); box-shadow: 0 24px 80px rgba(0,0,0,0.45), inset 0 0 60px rgba(56,189,248,0.06); image-rendering: pixelated; touch-action: none; }
        .coyote-touch { display: none; gap: 0.5rem; }
        .coyote-touch button { flex: 1; padding: 0.65rem; font-weight: 800; border-radius: 12px; border: 1px solid rgba(255,255,255,0.15); background: rgba(0,0,0,0.35); color: #e2e8f0; }
        .coyote-touch .jmp { background: rgba(251,191,36,0.25); border-color: rgba(251,191,36,0.45); }
        @media (max-width: 768px) { .coyote-touch { display: flex; } .coyote-canvas { height: 260px; } }
        .coyote-toast { position: absolute; left: 50%; top: 3.2rem; transform: translateX(-50%); background: rgba(15,23,42,0.92); border: 1px solid rgba(251,191,36,0.4); color: #fde68a; padding: 0.45rem 0.85rem; border-radius: 10px; font-weight: 700; font-size: 0.85rem; pointer-events: none; white-space: nowrap; }
      `}</style>
    </div>
  );
}