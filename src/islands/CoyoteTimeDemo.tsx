import { useEffect, useRef, useState } from "react";
import { motion, AnimatePresence, useReducedMotion } from "motion/react";

const GRAVITY = 0.42;
const JUMP_V = -9.2;
const RUN_SPEED = 3.2;
const LEDGE_Y = 0.62;
const COYOTE_MS_ON = 140;

type Player = { x: number; y: number; vx: number; vy: number; onGround: boolean; coyoteUntil: number };

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

export default function CoyoteTimeDemo() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [coyoteOn, setCoyoteOn] = useState(true);
  const [jumpQueued, setJumpQueued] = useState<string | null>(null);
  const reduced = useReducedMotion();
  const stateRef = useRef({
    keys: { left: false, right: false, jump: false },
    player: { x: 0.22, y: LEDGE_Y, vx: 0, vy: 0, onGround: true, coyoteUntil: 0 } as Player,
    lastT: 0,
    graceLeft: 0,
    walkedOff: false,
  });

  const bindTouch = (left: boolean, down: boolean) => {
    if (left) stateRef.current.keys.left = down;
    else stateRef.current.keys.right = down;
  };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      canvas.width = rect.width * dpr;
      canvas.height = rect.height * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    window.addEventListener("resize", resize);

    const onKey = (e: KeyboardEvent, down: boolean) => {
      const k = e.key.toLowerCase();
      if (k === "arrowleft" || k === "a") stateRef.current.keys.left = down;
      if (k === "arrowright" || k === "d") stateRef.current.keys.right = down;
      if (k === " " || k === "arrowup" || k === "w") {
        stateRef.current.keys.jump = down;
        if (down) e.preventDefault();
      }
    };
    window.addEventListener("keydown", (e) => onKey(e, true));
    window.addEventListener("keyup", (e) => onKey(e, false));

    let raf = 0;
    const loop = (t: number) => {
      const s = stateRef.current;
      if (!s.lastT) s.lastT = t;
      const dt = Math.min(32, t - s.lastT);
      s.lastT = t;
      const coyoteMs = coyoteOn ? COYOTE_MS_ON : 0;
      const w = canvas.clientWidth;
      const h = canvas.clientHeight;
      const ground = h * LEDGE_Y;
      const p = s.player;

      if (s.keys.left) p.vx = -RUN_SPEED;
      else if (s.keys.right) p.vx = RUN_SPEED;
      else p.vx *= 0.82;

      const wasGround = p.onGround;
      p.x += (p.vx * dt) / 100;
      p.vy += (GRAVITY * dt) / 16;
      p.y += (p.vy * dt) / 100;
      const feet = p.y * h;
      const onLedge = feet >= ground && p.x > 0.08 && p.x < 0.55;
      if (onLedge) {
        p.y = LEDGE_Y;
        p.vy = 0;
        p.onGround = true;
        s.walkedOff = false;
        if (coyoteMs > 0) p.coyoteUntil = t + coyoteMs;
      } else {
        p.onGround = false;
      }
      if (wasGround && !p.onGround && coyoteMs > 0) {
        p.coyoteUntil = t + coyoteMs;
        s.walkedOff = true;
      }
      s.graceLeft = Math.max(0, p.coyoteUntil - t);

      if (s.keys.jump && s.graceLeft > 0 && p.vy >= -1) {
        p.vy = JUMP_V;
        p.onGround = false;
        const coyoteJump = coyoteOn && s.walkedOff;
        setJumpQueued(coyoteJump ? "Coyote jump — grace window saved you" : "Jump");
        window.setTimeout(() => setJumpQueued(null), 1000);
        p.coyoteUntil = 0;
      }

      p.x = Math.max(0.05, Math.min(0.92, p.x));

      ctx.clearRect(0, 0, w, h);
      const sky = ctx.createLinearGradient(0, 0, w, h);
      sky.addColorStop(0, "#0c1222");
      sky.addColorStop(1, "#1a2744");
      ctx.fillStyle = sky;
      ctx.fillRect(0, 0, w, h);

      // stars
      ctx.fillStyle = "rgba(255,255,255,0.35)";
      for (let i = 0; i < 24; i++) {
        const sx = ((i * 97) % w) + ((i % 3) * 0.3);
        const sy = ((i * 53) % (ground - 20)) + 10;
        ctx.fillRect(sx, sy, 2, 2);
      }

      ctx.fillStyle = "#1e293b";
      ctx.fillRect(0, ground, w * 0.58, h - ground);
      ctx.fillStyle = "#2dd4bf";
      ctx.fillRect(0, ground - 4, w * 0.58, 4);

      if (coyoteOn && s.graceLeft > 0 && !p.onGround && !reduced) {
        const alpha = 0.2 + 0.45 * (s.graceLeft / coyoteMs);
        ctx.fillStyle = `rgba(251, 191, 36, ${alpha})`;
        ctx.beginPath();
        ctx.ellipse(p.x * w, ground - 6, 34, 16, 0, 0, Math.PI * 2);
        ctx.fill();
      }

      const px = p.x * w;
      const py = p.y * h - 30;
      ctx.fillStyle = "#f1f5f9";
      roundRect(ctx, px - 15, py, 30, 30, 8);
      ctx.fill();
      ctx.fillStyle = "#0f172a";
      roundRect(ctx, px - 8, py + 18, 16, 6, 2);
      ctx.fill();

      ctx.fillStyle = "#94a3b8";
      ctx.font = "600 11px system-ui,sans-serif";
      ctx.fillText(`${Math.round(s.graceLeft)}ms grace`, 12, 20);

      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [coyoteOn, reduced]);

  return (
    <div className="coyote-demo">
      <div className="coyote-hud">
        <label className="coyote-toggle">
          <input type="checkbox" checked={coyoteOn} onChange={(e) => setCoyoteOn(e.target.checked)} />
          <span>Coyote time {coyoteOn ? "on" : "off"}</span>
        </label>
        <p className="coyote-hint">Walk off the ledge, then jump within the grace window.</p>
        <AnimatePresence>
          {jumpQueued && (
            <motion.p
              className="coyote-flash"
              role="status"
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              transition={{ duration: reduced ? 0 : 0.25 }}
            >
              {jumpQueued}
            </motion.p>
          )}
        </AnimatePresence>
      </div>
      <canvas ref={canvasRef} className="coyote-canvas" aria-label="Platformer ledge coyote time demo" />
      <div className="coyote-touch" aria-label="Touch controls">
        <button type="button" onTouchStart={() => bindTouch(true, true)} onTouchEnd={() => bindTouch(true, false)}>
          ◀
        </button>
        <button
          type="button"
          className="jump"
          onTouchStart={() => {
            stateRef.current.keys.jump = true;
          }}
          onTouchEnd={() => {
            stateRef.current.keys.jump = false;
          }}
        >
          Jump
        </button>
        <button type="button" onTouchStart={() => bindTouch(false, true)} onTouchEnd={() => bindTouch(false, false)}>
          ▶
        </button>
      </div>
      <style>{`
        .coyote-demo { display: flex; flex-direction: column; gap: 0.75rem; }
        .coyote-hud { padding: 0.85rem 1rem; border-radius: 14px; background: rgba(15,23,42,0.8); border: 1px solid rgba(255,255,255,0.08); }
        .coyote-toggle { display: flex; align-items: center; gap: 0.6rem; font-weight: 600; cursor: pointer; }
        .coyote-toggle input { width: 1.15rem; height: 1.15rem; accent-color: #fbbf24; }
        .coyote-hint { margin: 0.45rem 0 0; font-size: 0.88rem; opacity: 0.82; line-height: 1.45; }
        .coyote-flash { margin: 0.55rem 0 0; color: #fbbf24; font-size: 0.92rem; font-weight: 650; }
        .coyote-canvas { width: 100%; height: min(52vw, 300px); border-radius: 16px; border: 1px solid rgba(255,255,255,0.12); background: #0f172a; touch-action: none; }
        .coyote-touch { display: none; gap: 0.5rem; justify-content: center; }
        .coyote-touch button { flex: 1; max-width: 5rem; padding: 0.65rem; font: inherit; font-weight: 700; border-radius: 12px; border: 1px solid rgba(255,255,255,0.15); background: rgba(255,255,255,0.06); color: inherit; }
        .coyote-touch .jump { max-width: 6.5rem; background: rgba(251,191,36,0.2); border-color: rgba(251,191,36,0.4); }
        @media (max-width: 720px) { .coyote-touch { display: flex; } }
        @media (prefers-reduced-motion: reduce) { .coyote-canvas { height: 220px; } }
      `}</style>
    </div>
  );
}