import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { demoChromeCss } from "./demo-chrome";

const COYOTE_MS = 140;

type Particle = { x: number; y: number; vx: number; vy: number; life: number; hue: number };

export default function CoyoteTimeDemo() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [on, setOn] = useState(true);
  const [toast, setToast] = useState<{ text: string; ok: boolean } | null>(null);
  const reduced = useReducedMotion();
  const sim = useRef({
    keys: { l: false, r: false, j: false },
    px: 100,
    py: 0,
    vx: 0,
    vy: 0,
    onGround: true,
    grace: 0,
    shake: 0,
    zoom: 1,
    jumped: false,
    floor: 220,
    ledgeR: 320,
    particles: [] as Particle[],
    clouds: [0.1, 0.35, 0.62, 0.85],
  });

  const burst = (x: number, y: number, ok: boolean) => {
    const parts = sim.current.particles;
    for (let i = 0; i < (reduced ? 4 : 18); i++) {
      const a = (Math.PI * 2 * i) / 18;
      parts.push({
        x,
        y,
        vx: Math.cos(a) * (1 + Math.random() * 3),
        vy: Math.sin(a) * (1 + Math.random() * 3),
        life: 1,
        hue: ok ? 48 : 0,
      });
    }
  };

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
      s.floor = r.height * 0.72;
      s.ledgeR = r.width * 0.58;
      s.py = s.floor - 42;
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(c);
    addEventListener("resize", resize);

    const key = (e: KeyboardEvent, d: boolean) => {
      const k = e.key.toLowerCase();
      if (k === "a" || k === "arrowleft") sim.current.keys.l = d;
      if (k === "d" || k === "arrowright") sim.current.keys.r = d;
      if (k === " " || k === "w" || k === "arrowup") {
        sim.current.keys.j = d;
        if (d) e.preventDefault();
      }
    };
    addEventListener("keydown", (e) => key(e, true));
    addEventListener("keyup", (e) => key(e, false));

    const drawRunner = (ctx: CanvasRenderingContext2D, x: number, y: number, squash: number, face: number, run: number) => {
      ctx.save();
      ctx.translate(x, y);
      ctx.scale(face, 1);
      const bob = Math.sin(run * 0.4) * 2;
      const h = 38 * squash;
      // scarf trail
      ctx.fillStyle = "rgba(251,191,36,0.55)";
      ctx.fillRect(-22 - bob, -h + 8, 8, 4);
      ctx.fillStyle = "#22d3ee";
      ctx.fillRect(-12, -h, 24, h * 0.52);
      ctx.fillStyle = "#0891b2";
      ctx.fillRect(-10, -h + 6, 20, h * 0.34);
      ctx.fillStyle = "#fde68a";
      ctx.fillRect(-10, -h - 12, 20, 12);
      ctx.fillStyle = "#0f172a";
      ctx.fillRect(-6, -h - 9, 4, 4);
      ctx.fillRect(3, -h - 9, 4, 4);
      const leg = Math.sin(run) * 6;
      ctx.fillStyle = "#f97316";
      ctx.fillRect(-8, -h * 0.28 + leg, 6, 12);
      ctx.fillRect(2, -h * 0.28 - leg, 6, 12);
      ctx.fillStyle = "#1e293b";
      ctx.fillRect(-9, -h * 0.1, 8, 6);
      ctx.restore();
    };

    let frame = 0;
    let id = 0;
    const loop = () => {
      frame++;
      const s = sim.current;
      const w = c.clientWidth;
      const h = c.clientHeight;
      if (w < 2) {
        id = requestAnimationFrame(loop);
        return;
      }
      const coyoteMs = on ? COYOTE_MS : 0;
      const floor = s.floor;
      const ledgeL = w * 0.05;
      const ledgeR = s.ledgeR;

      if (s.keys.l) s.vx = -2.6;
      else if (s.keys.r) s.vx = 2.6;
      else s.vx *= 0.82;

      const was = s.onGround;
      s.px += s.vx;
      s.vy += 0.34;
      s.py += s.vy;
      const feet = s.py + 8;
      const onLedge = feet >= floor - 1 && s.px >= ledgeL && s.px <= ledgeR;
      if (onLedge) {
        s.py = floor - 42;
        s.vy = 0;
        s.onGround = true;
        s.jumped = false;
        if (coyoteMs) s.grace = coyoteMs;
        if (was === false && s.vy > 2) burst(s.px, floor - 10, true);
      } else s.onGround = false;
      if (was && !s.onGround && coyoteMs) s.grace = coyoteMs;
      s.grace = Math.max(0, s.grace - 16);

      if (s.keys.j && !s.jumped && (s.onGround || s.grace > 0)) {
        s.vy = -8.2;
        s.onGround = false;
        s.jumped = true;
        const coyote = !was && on && s.grace > 0;
        if (!on && !was) {
          setToast({ text: "Fail — coyote time off", ok: false });
          burst(s.px, s.py + 20, false);
        } else if (coyote) {
          setToast({ text: "Coyote save!", ok: true });
          s.shake = reduced ? 0 : 10;
          s.zoom = reduced ? 1 : 1.06;
          burst(s.px, s.py + 24, true);
        } else {
          setToast({ text: "Jump", ok: true });
          burst(s.px, s.py + 24, true);
        }
        window.setTimeout(() => setToast(null), 1000);
        s.grace = 0;
      }
      if (!s.keys.j) s.jumped = false;

      s.px = Math.max(ledgeL, Math.min(w - 24, s.px));
      if (s.py > h) {
        s.py = floor - 42;
        s.px = ledgeL + 40;
        s.vy = 0;
      }

      s.particles = s.particles
        .map((p) => ({ ...p, x: p.x + p.vx, y: p.y + p.vy, vy: p.vy + 0.08, life: p.life - 0.035 }))
        .filter((p) => p.life > 0);

      if (s.shake > 0) s.shake *= 0.86;
      if (s.zoom > 1) s.zoom += (1 - s.zoom) * 0.08;

      const sx = (Math.random() - 0.5) * s.shake;
      const sy = (Math.random() - 0.5) * s.shake;
      ctx.save();
      ctx.translate(w / 2, h / 2);
      ctx.scale(s.zoom, s.zoom);
      ctx.translate(-w / 2 + sx, -h / 2 + sy);
      ctx.clearRect(-20, -20, w + 40, h + 40);

      const sky = ctx.createLinearGradient(0, 0, 0, h);
      sky.addColorStop(0, "#1a4a7a");
      sky.addColorStop(0.55, "#0f2844");
      sky.addColorStop(1, "#071018");
      ctx.fillStyle = sky;
      ctx.fillRect(0, 0, w, h);

      s.clouds.forEach((cx, i) => {
        const ox = ((cx * w + frame * (0.2 + i * 0.05)) % (w + 120)) - 60;
        ctx.fillStyle = `rgba(255,255,255,${0.04 + i * 0.01})`;
        ctx.beginPath();
        ctx.ellipse(ox, 40 + i * 22, 50 + i * 10, 16, 0, 0, Math.PI * 2);
        ctx.fill();
      });

      ctx.fillStyle = "#1a3348";
      ctx.beginPath();
      ctx.moveTo(ledgeR + 40, floor);
      ctx.lineTo(ledgeR + 120, floor - 70);
      ctx.lineTo(w, floor - 20);
      ctx.lineTo(w, floor);
      ctx.fill();

      ctx.fillStyle = "#452f1e";
      ctx.fillRect(0, floor, ledgeR, h - floor);
      ctx.fillStyle = "#4ade80";
      for (let i = 0; i < ledgeR; i += 10) ctx.fillRect(i, floor - 6, 8, 6);
      ctx.fillStyle = "#86efac";
      ctx.fillRect(0, floor - 2, ledgeR, 2);

      if (on && s.grace > 0 && !s.onGround && !reduced) {
        ctx.strokeStyle = `rgba(251,191,36,${0.45 + (s.grace / coyoteMs) * 0.45})`;
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.arc(s.px, floor - 10, 38, Math.PI * 1.08, Math.PI * 1.92);
        ctx.stroke();
      }

      for (const p of s.particles) {
        ctx.globalAlpha = p.life;
        ctx.fillStyle = p.hue ? `hsl(${p.hue} 90% 65%)` : `hsl(0 80% 60%)`;
        ctx.fillRect(p.x, p.y, 4, 4);
      }
      ctx.globalAlpha = 1;

      const squash = s.vy < -1.5 ? 1.08 : s.vy > 1.5 ? 0.88 : 1;
      drawRunner(ctx, s.px, s.py, squash, s.vx < 0 ? -1 : 1, frame);

      // in-canvas HUD bar
      ctx.fillStyle = "rgba(0,0,0,0.55)";
      ctx.fillRect(0, h - 36, w, 36);
      ctx.fillStyle = on ? "#fbbf24" : "#64748b";
      ctx.font = "bold 11px ui-monospace,monospace";
      ctx.fillText(`COYOTE ${on ? "ON" : "OFF"}`, 12, h - 14);
      ctx.fillStyle = "rgba(148,163,184,0.9)";
      ctx.fillText(`${Math.ceil(s.grace)}ms grace`, w - 96, h - 14);
      ctx.fillText("← → · Space", w / 2 - 36, h - 14);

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
    <div className="dt-demo-root coyote">
      <div className="coyote-stage">
        <canvas ref={canvasRef} className="coyote-canvas" aria-label="Coyote time platformer demo" />
        <button
          type="button"
          className="coyote-hud-toggle"
          onClick={() => setOn((v) => !v)}
          aria-pressed={on}
        >
          Toggle coyote time
        </button>
        <AnimatePresence>
          {toast && (
            <motion.div
              className={`coyote-toast ${toast.ok ? "ok" : "bad"}`}
              initial={{ opacity: 0, scale: 0.92 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0 }}
            >
              {toast.text}
            </motion.div>
          )}
        </AnimatePresence>
      </div>
      <div className="coyote-touch" role="group" aria-label="Touch controls">
        <button type="button" onPointerDown={() => (sim.current.keys.l = true)} onPointerUp={() => (sim.current.keys.l = false)}>◀</button>
        <button type="button" className="jmp" onPointerDown={() => (sim.current.keys.j = true)} onPointerUp={() => (sim.current.keys.j = false)}>Jump</button>
        <button type="button" onPointerDown={() => (sim.current.keys.r = true)} onPointerUp={() => (sim.current.keys.r = false)}>▶</button>
      </div>
      <style>{demoChromeCss}{`
        .coyote { display: flex; flex-direction: column; gap: 0.5rem; --demo-accent: #fbbf24; }
        .coyote-stage { position: relative; width: 100%; }
        .coyote-canvas { display: block; width: 100%; height: min(52vw, 440px); min-height: 280px; border-radius: 22px; border: 3px solid rgba(56,189,248,0.35); box-shadow: 0 30px 90px rgba(0,0,0,0.5), 0 0 0 1px rgba(251,191,36,0.12) inset; touch-action: none; background: #0c1830; }
        .coyote-hud-toggle { position: absolute; left: 8px; bottom: 8px; width: 110px; height: 28px; opacity: 0; cursor: pointer; }
        .coyote-toast { position: absolute; top: 14px; left: 50%; transform: translateX(-50%); padding: 0.5rem 1rem; border-radius: 12px; font-weight: 800; font-size: 0.88rem; font-family: inherit; pointer-events: none; z-index: 2; }
        .coyote-toast.ok { background: rgba(6,78,59,0.92); border: 1px solid #34d399; color: #a7f3d0; }
        .coyote-toast.bad { background: rgba(69,10,10,0.92); border: 1px solid #f87171; color: #fecaca; }
        .coyote-touch { display: none; gap: 0.5rem; }
        .coyote-touch button { flex: 1; padding: 0.7rem; min-height: 44px; font-weight: 800; border-radius: 12px; border: 1px solid rgba(255,255,255,0.15); background: rgba(0,0,0,0.4); color: #e2e8f0; }
        .coyote-touch .jmp { background: rgba(251,191,36,0.28); border-color: rgba(251,191,36,0.45); }
        @media (max-width: 768px) { .coyote-touch { display: flex; } }
      `}</style>
    </div>
  );
}