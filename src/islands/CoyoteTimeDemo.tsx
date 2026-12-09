import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { demoChromeCss } from "./demo-chrome";
import { isOgCaptureMode, markOgReady } from "../lib/og-capture";
import {
  assetByFile,
  drawArtSkeleton,
  drawParallaxLayer,
  drawSprite,
  loadArtPack,
  pixelScaleForHeight,
  reportStageCharacterMetrics,
  spriteBounds,
  type ArtPack,
  type SpriteBounds,
} from "./art-pack";

const COYOTE_MS = 140;
const SLUG = "coyote-time";
const ogCapture = isOgCaptureMode();

/** Idle height vs stage — wider desktop stays small in the canyon; narrow stages match ~42%. */
function charHeightTargetFrac(stageW: number) {
  return stageW < 480 ? 0.43 : 0.2;
}

type Particle = { x: number; y: number; vx: number; vy: number; life: number; hue: number };
type GhostTrail = { x: number; y: number; pose: string };

export default function CoyoteTimeDemo() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const packRef = useRef<ArtPack | null>(null);
  const scalesRef = useRef({ char: 1, ledge: 1 });
  const stageSizeRef = useRef("");
  const [artReady, setArtReady] = useState(false);
  const [on, setOn] = useState(true);
  const [toast, setToast] = useState<{ text: string; ok: boolean } | null>(null);
  const reduced = useReducedMotion();
  const ogSeeded = useRef(false);
  const sim = useRef({
    keys: { l: false, r: false, j: false },
    px: 96,
    airY: 0,
    vx: 0,
    vy: 0,
    onGround: true,
    grace: 0,
    shake: 0,
    zoom: 1,
    jumped: false,
    floorY: 220,
    lipWorld: 400,
    ledgeStart: 0,
    particles: [] as Particle[],
    ghosts: [] as GhostTrail[],
    landSquash: 0,
    runPhase: 0,
  });

  useEffect(() => {
    let cancelled = false;
    loadArtPack(SLUG)
      .then((p) => {
        if (!cancelled) {
          packRef.current = p;
          setArtReady(true);
        }
      })
      .catch(() => setArtReady(false));
    return () => {
      cancelled = true;
    };
  }, []);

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

  const poseKeys = (s: typeof sim.current): { body: string; ghost?: string } => {
    if (s.landSquash > 0) return { body: "coyote-land.webp" };
    if (!s.onGround || s.airY < -2) {
      if (s.vy < -0.35) return { body: "coyote-jump.webp" };
      return { body: "coyote-fall.webp", ghost: "coyote-fall-ghost.webp" };
    }
    if (Math.abs(s.vx) < 0.35) return { body: "coyote-idle.webp", ghost: "coyote-idle-ghost.webp" };
    const run = (Math.floor(s.runPhase) % 4) + 1;
    return { body: `coyote-run-${run}.webp`, ghost: `coyote-run-${run}-ghost.webp` };
  };

  const recomputeScales = (pack: ArtPack, stageW: number, h: number) => {
    const body = assetByFile(pack, "coyote-idle.webp");
    const ledge = assetByFile(pack, "ledge.webp");
    if (body) {
      const targetH = h * charHeightTargetFrac(stageW);
      scalesRef.current.char = pixelScaleForHeight(body.img, body.meta, targetH);
    }
    if (ledge) {
      scalesRef.current.ledge = pixelScaleForHeight(ledge.img, ledge.meta, h * 0.34);
    }
  };

  const drawLedgeTiles = (ctx: CanvasRenderingContext2D, pack: ArtPack, lipWorld: number, floorY: number) => {
    const ledge = assetByFile(pack, "ledge.webp");
    if (!ledge) return;
    const ls = scalesRef.current.ledge;
    const step = ledge.img.width * ls * 0.72;
    for (let lip = lipWorld; lip > lipWorld - 4000; lip -= step) {
      drawSprite(ctx, ledge.img, ledge.meta, lip, floorY, ls);
    }
  };

  /**
   * Canyon depth below the lip only — sky/mesas are already full-width behind this.
   * No extra mesa tiles (avoids pasted rectangles / mirror artifacts).
   */
  const drawCanyonDrop = (
    ctx: CanvasRenderingContext2D,
    lipScreen: number,
    floorY: number,
    viewW: number,
    h: number
  ) => {
    if (lipScreen >= viewW - 2) return;

    const abyss = ctx.createLinearGradient(0, floorY, 0, h);
    abyss.addColorStop(0, "rgba(8,10,24,0.12)");
    abyss.addColorStop(0.05, "rgba(10,14,32,0.52)");
    abyss.addColorStop(0.38, "rgba(5,8,22,0.72)");
    abyss.addColorStop(1, "rgba(2,3,12,0.85)");
    ctx.fillStyle = abyss;
    ctx.fillRect(lipScreen, floorY + 1, viewW - lipScreen + 4, h - floorY);

    const shelfY = h * 0.87;
    const shelf = ctx.createLinearGradient(0, shelfY - 16, 0, shelfY + 20);
    shelf.addColorStop(0, "rgba(0,0,0,0)");
    shelf.addColorStop(0.45, "rgba(72,58,88,0.22)");
    shelf.addColorStop(0.55, "rgba(58,48,78,0.32)");
    shelf.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = shelf;
    ctx.fillRect(lipScreen, shelfY - 18, viewW - lipScreen + 4, 38);

    const cliffW = Math.max(18, viewW * 0.018);
    const cliff = ctx.createLinearGradient(lipScreen - 4, floorY - 32, lipScreen + cliffW, h);
    cliff.addColorStop(0, "#d97745");
    cliff.addColorStop(0.3, "#9a4e2e");
    cliff.addColorStop(0.65, "#4a2518");
    cliff.addColorStop(1, "#120805");
    ctx.fillStyle = cliff;
    ctx.beginPath();
    ctx.moveTo(lipScreen, floorY - 28);
    ctx.lineTo(lipScreen + cliffW, floorY - 4);
    ctx.lineTo(lipScreen + cliffW * 0.65, h);
    ctx.lineTo(lipScreen - 3, h);
    ctx.closePath();
    ctx.fill();

    ctx.strokeStyle = "rgba(253,211,77,0.65)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(lipScreen, floorY);
    ctx.lineTo(lipScreen, floorY + 32);
    ctx.stroke();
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
      c.width = Math.round(r.width * dpr);
      c.height = Math.round(r.height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const s = sim.current;
      s.floorY = r.height * 0.72;
      s.lipWorld = r.width * 0.58;
      s.ledgeStart = s.lipWorld - r.width * 0.48;
      if (packRef.current?.ready) recomputeScales(packRef.current, r.width, r.height);
      s.px = Math.min(s.px, s.lipWorld - 8);
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(c);
    addEventListener("resize", resize);

    const onKeyDown = (e: KeyboardEvent) => {
      const k = e.key.toLowerCase();
      if (k === "a" || k === "arrowleft") sim.current.keys.l = true;
      if (k === "d" || k === "arrowright") sim.current.keys.r = true;
      if (k === " " || k === "w" || k === "arrowup") {
        sim.current.keys.j = true;
        e.preventDefault();
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      const k = e.key.toLowerCase();
      if (k === "a" || k === "arrowleft") sim.current.keys.l = false;
      if (k === "d" || k === "arrowright") sim.current.keys.r = false;
      if (k === " " || k === "w" || k === "arrowup") sim.current.keys.j = false;
    };
    addEventListener("keydown", onKeyDown);
    addEventListener("keyup", onKeyUp);

    let frame = 0;
    let id = 0;
    const loop = () => {
      frame++;
      const s = sim.current;
      const pack = packRef.current;
      const w = c.clientWidth;
      const h = c.clientHeight;
      if (w < 2) {
        id = requestAnimationFrame(loop);
        return;
      }

      const coyoteMs = on ? COYOTE_MS : 0;
      const floorY = s.floorY;
      const lip = s.lipWorld;

      if (!reduced && !ogCapture) {
        if (s.keys.l) s.vx = -2.6;
        else if (s.keys.r) s.vx = 2.6;
        else s.vx *= 0.82;

        const was = s.onGround;
        s.px += s.vx;
        s.vy += 0.34;
        s.airY += s.vy;
        const onLedge = s.px >= s.ledgeStart && s.px <= lip + 2 && s.airY >= -1.5;
        if (onLedge) {
          s.airY = 0;
          s.vy = 0;
          if (!s.onGround && !was) s.landSquash = 14;
          s.onGround = true;
          s.jumped = false;
          if (coyoteMs) s.grace = coyoteMs;
        } else {
          s.onGround = false;
        }
        if (was && !s.onGround && coyoteMs) s.grace = coyoteMs;
        s.grace = Math.max(0, s.grace - 16);

        if (s.keys.j && !s.jumped && (s.onGround || s.grace > 0)) {
          s.vy = -8.2;
          s.onGround = false;
          s.jumped = true;
          const coyote = !was && on && s.grace > 0;
          if (!on && !was) {
            setToast({ text: "Fail — coyote time off", ok: false });
            burst(s.px - (s.px - w * 0.35), floorY - 20, false);
          } else if (coyote) {
            setToast({ text: "Coyote save!", ok: true });
            s.shake = reduced ? 0 : 10;
            s.zoom = reduced ? 1 : 1.06;
            burst(s.px - (s.px - w * 0.35), floorY - 20, true);
          } else {
            setToast({ text: "Jump", ok: true });
            burst(s.px - (s.px - w * 0.35), floorY - 20, true);
          }
          window.setTimeout(() => setToast(null), 1000);
          s.grace = 0;
        }
        if (!s.keys.j) s.jumped = false;

        const bodyMeta = pack?.ready ? assetByFile(pack, "coyote-idle.webp") : null;
        if (bodyMeta && scalesRef.current.char > 0) {
          const charS = scalesRef.current.char;
          const ay = bodyMeta.meta.anchor?.y ?? bodyMeta.img.height;
          const topMargin = h * 0.05;
          const minAirY = topMargin + ay * charS - floorY;
          if (s.airY < minAirY) {
            s.airY = minAirY;
            if (s.vy < 0) s.vy = 0;
          }
        }

        s.px = Math.max(s.ledgeStart - 20, Math.min(lip + 80, s.px));
        if (s.airY > 160) {
          s.airY = 0;
          s.px = s.ledgeStart + 40;
          s.vy = 0;
        }
        if (Math.abs(s.vx) > 0.4) s.runPhase += 0.12 + Math.abs(s.vx) * 0.04;
        if (s.landSquash > 0) s.landSquash -= 1;
      }

      s.particles = s.particles
        .map((p) => ({ ...p, x: p.x + p.vx, y: p.y + p.vy, vy: p.vy + 0.08, life: p.life - 0.035 }))
        .filter((p) => p.life > 0);

      if (s.shake > 0) s.shake *= 0.86;
      if (s.zoom > 1) s.zoom += (1 - s.zoom) * 0.08;

      const camX = Math.max(0, s.px - w * 0.34);
      const sx = (Math.random() - 0.5) * s.shake;
      const sy = (Math.random() - 0.5) * s.shake;

      ctx.save();
      ctx.translate(w / 2, h / 2);
      ctx.scale(s.zoom, s.zoom);
      ctx.translate(-w / 2 + sx, -h / 2 + sy);
      ctx.clearRect(-20, -20, w + 40, h + 40);

      let charBounds: SpriteBounds | null = null;

      if (!pack?.ready) {
        drawArtSkeleton(ctx, w, h, "#38bdf8");
        ctx.restore();
        reportStageCharacterMetrics(c, null, w, h);
        id = requestAnimationFrame(loop);
        return;
      }

      const stageKey = `${w}x${h}`;
      if (stageSizeRef.current !== stageKey) {
        recomputeScales(pack, w, h);
        stageSizeRef.current = stageKey;
      }

      if (ogCapture && pack?.ready && !ogSeeded.current) {
        ogSeeded.current = true;
        s.px = s.lipWorld - 52;
        s.airY = -30;
        s.onGround = false;
        s.vy = -1.2;
        s.vx = 3.2;
        s.grace = 0;
        s.jumped = true;
      }

      const sky = assetByFile(pack, "bg-1-sky.webp");
      const mesas = assetByFile(pack, "bg-2-mesas.webp");
      const foliage = assetByFile(pack, "bg-3-foliage.webp");
      if (sky) drawParallaxLayer(ctx, sky.img, sky.meta, camX, w, h, "cover-sky");
      if (mesas) drawParallaxLayer(ctx, mesas.img, mesas.meta, camX, w, h, "bottom");

      const lipScreen = lip - camX;
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, lipScreen + 4, h);
      ctx.clip();
      if (foliage) drawParallaxLayer(ctx, foliage.img, foliage.meta, camX, w, h, "bottom");
      ctx.restore();

      ctx.save();
      ctx.translate(-camX, 0);
      drawLedgeTiles(ctx, pack, lip, floorY);
      ctx.restore();

      drawCanyonDrop(ctx, lipScreen, floorY, w, h);

      const poses = poseKeys(s);
      const footY = floorY + s.airY;
      const footScreenX = s.px - camX;

      if (on && s.grace > 0 && !s.onGround && !reduced) {
        s.ghosts.push({ x: s.px, y: floorY, pose: poses.ghost ?? poses.body.replace(".webp", "-ghost.webp") });
        if (s.ghosts.length > 10) s.ghosts.shift();
        ctx.strokeStyle = `rgba(56,189,248,${0.35 + (s.grace / coyoteMs) * 0.45})`;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(footScreenX, floorY - 8, 36, Math.PI * 1.05, Math.PI * 1.95);
        ctx.stroke();
      } else if (s.ghosts.length) s.ghosts.length = 0;

      const charScale = scalesRef.current.char;
      ctx.save();
      ctx.translate(-camX, 0);
      for (const g of s.ghosts) {
        const ghost = assetByFile(pack, g.pose);
        if (!ghost) continue;
        drawSprite(ctx, ghost.img, ghost.meta, g.x, g.y, charScale, { alpha: 0.38 });
      }

      const body = assetByFile(pack, poses.body);
      if (body) {
        const squashY = s.landSquash > 0 ? 0.82 : s.vy < -1.2 ? 1.06 : s.vy > 1.2 ? 0.92 : 1;
        const squashX = s.landSquash > 0 ? 1.08 : 1;
        const flip = s.vx < -0.2;
        drawSprite(ctx, body.img, body.meta, s.px, floorY + s.airY, charScale, {
          flipX: flip,
          squashY,
          squashX,
        });
        charBounds = spriteBounds(body.img, body.meta, footScreenX, footY, charScale, {
          flipX: flip,
          squashY,
          squashX,
        });
      }
      ctx.restore();

      for (const p of s.particles) {
        ctx.globalAlpha = p.life;
        ctx.fillStyle = p.hue ? `hsl(${p.hue} 90% 65%)` : `hsl(0 80% 60%)`;
        ctx.fillRect(p.x, p.y, 4, 4);
      }
      ctx.globalAlpha = 1;

      ctx.fillStyle = "rgba(0,0,0,0.55)";
      ctx.fillRect(0, h - 36, w, 36);
      ctx.fillStyle = on ? "#fbbf24" : "#64748b";
      ctx.font = "bold 11px ui-monospace,monospace";
      ctx.fillText(`COYOTE ${on ? "ON" : "OFF"}`, 12, h - 14);
      ctx.fillStyle = "rgba(148,163,184,0.9)";
      ctx.fillText(`${Math.ceil(s.grace)}ms grace`, w - 96, h - 14);
      ctx.fillText("← → · Space", w / 2 - 36, h - 14);

      ctx.restore();
      reportStageCharacterMetrics(c, charBounds, w, h);
      c.dataset.dtCoyoteAirY = s.airY.toFixed(2);
      if (ogCapture && pack?.ready && ogSeeded.current) markOgReady(c);
      id = requestAnimationFrame(loop);
    };
    id = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(id);
      ro.disconnect();
      removeEventListener("resize", resize);
      removeEventListener("keydown", onKeyDown);
      removeEventListener("keyup", onKeyUp);
    };
  }, [on, reduced, artReady]);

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
        .coyote-hud-toggle { position: absolute; left: 8px; bottom: 44px; width: 140px; height: 44px; opacity: 0; cursor: pointer; }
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