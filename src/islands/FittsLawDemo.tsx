import { useCallback, useEffect, useRef, useState } from "react";
import gsap from "gsap";
import { useReducedMotion } from "motion/react";
import { demoChromeCss } from "./demo-chrome";
import { getCanvasDpr } from "../lib/canvas-dpr";
import {
  assetByFile,
  drawSprite,
  loadArtPack,
  reportStageCharacterMetrics,
  spriteBounds,
  type ArtPack,
  type SpriteBounds,
} from "./art-pack";

const SLUG = "fitts-law";
export type FlLayoutMode = "cramped" | "fitts";

/** Index of difficulty per Fitts (1954): ID = log2(D/W + 1). */
export function fittsIndex(distance: number, width: number) {
  return Math.log2(distance / width + 1);
}

export function estimateMs(index: number) {
  const a = 50;
  const b = 150;
  return Math.round(a + b * index);
}

type TargetRect = { x: number; y: number; w: number; h: number; cx: number; cy: number };

type SceneLayout = {
  start: { x: number; y: number };
  target: TargetRect;
  panel: { x: number; y: number; w: number; h: number };
  charX: number;
  charFloor: number;
  charScale: number;
  id: number;
  estMs: number;
};

function layoutScene(ww: number, hh: number, mode: FlLayoutMode): SceneLayout {
  const panelW = Math.min(ww * 0.52, 280);
  const panelH = Math.min(hh * 0.58, 220);
  const panelX = ww * 0.46;
  const panelY = hh * 0.14;
  const start = { x: panelX + panelW * 0.22, y: panelY + panelH * 0.78 };
  const cramped: TargetRect = {
    w: Math.max(22, ww * 0.06),
    h: Math.max(22, ww * 0.06),
    x: panelX + panelW - Math.max(22, ww * 0.06) - 8,
    y: panelY + 10,
    cx: 0,
    cy: 0,
  };
  cramped.cx = cramped.x + cramped.w / 2;
  cramped.cy = cramped.y + cramped.h / 2;
  const fitts: TargetRect = {
    w: Math.max(56, ww * 0.16),
    h: Math.max(44, ww * 0.11),
    x: start.x - Math.max(56, ww * 0.16) * 0.35,
    y: start.y - Math.max(44, ww * 0.11) - 12,
    cx: 0,
    cy: 0,
  };
  fitts.cx = fitts.x + fitts.w / 2;
  fitts.cy = fitts.y + fitts.h / 2;
  const target = mode === "cramped" ? cramped : fitts;
  const dist = Math.hypot(target.cx - start.x, target.cy - start.y);
  const id = fittsIndex(dist, target.w);
  return {
    start,
    target,
    panel: { x: panelX, y: panelY, w: panelW, h: panelH },
    charX: ww * 0.12,
    charFloor: hh * 0.92,
    charScale: Math.min(0.95, (hh * 0.42) / 244),
    id,
    estMs: estimateMs(id),
  };
}

export function deriveFlStatus(
  mode: FlLayoutMode,
  phase: "idle" | "moving" | "hit",
  layout: SceneLayout | null,
  inFlight: boolean
) {
  const modeLabel = mode === "cramped" ? "Cramped chrome" : "Fitts-friendly";
  if (!layout) return `${modeLabel} — loading scene…`;
  const idStr = layout.id.toFixed(1);
  const core = `ID ${idStr} · est. ${layout.estMs} ms`;
  if (phase === "hit") {
    return `${core} — Hit! ${mode === "cramped" ? "Slow path to tiny control" : "Fast tap in thumb zone"}`;
  }
  if (inFlight || phase === "moving") {
    return `${core} · ${inFlight ? "1" : "0"} in flight — Moving to ${mode === "cramped" ? "tiny close" : "primary save"}`;
  }
  return `${core} — ${modeLabel}: tap Run trial or the drawn target`;
}

function poseFor(phase: "idle" | "moving" | "hit", mode: FlLayoutMode): string {
  if (phase === "hit") return mode === "cramped" ? "user-reach.webp" : "user-relieved.webp";
  if (phase === "moving") return mode === "cramped" ? "user-reach.webp" : "user-tap.webp";
  return "user-calm.webp";
}

function drawBackdrop(ctx: CanvasRenderingContext2D, pack: ArtPack, ww: number, hh: number) {
  const bg = assetByFile(pack, "bg-1-desk.webp");
  if (!bg) return;
  const scale = Math.max(ww / bg.img.width, hh / bg.img.height) * 1.04;
  const dw = bg.img.width * scale;
  const dh = bg.img.height * scale;
  ctx.drawImage(bg.img, (ww - dw) / 2, hh - dh, dw, dh);
}

function drawPanel(ctx: CanvasRenderingContext2D, layout: SceneLayout) {
  const { panel, target, mode } = layout;
  ctx.fillStyle = "rgba(15,23,42,0.72)";
  ctx.strokeStyle = "rgba(45,212,191,0.45)";
  ctx.lineWidth = 2;
  roundRect(ctx, panel.x, panel.y, panel.w, panel.h, 14);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = "rgba(148,163,184,0.35)";
  for (let i = 0; i < 3; i++) {
    const barW = panel.w * (0.35 + i * 0.12);
    roundRect(ctx, panel.x + 14, panel.y + 38 + i * 22, barW, 10, 4);
    ctx.fill();
  }
  const label = mode === "cramped" ? "×" : "Save";
  ctx.fillStyle = mode === "cramped" ? "rgba(248,113,113,0.92)" : "rgba(45,212,191,0.95)";
  roundRect(ctx, target.x, target.y, target.w, target.h, mode === "cramped" ? 6 : 12);
  ctx.fill();
  ctx.strokeStyle = "rgba(255,255,255,0.65)";
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.fillStyle = "#0f172a";
  ctx.font = `700 ${Math.max(12, target.h * 0.42)}px system-ui,sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(label, target.cx, target.cy + 1);
}

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

function publishData(
  canvas: HTMLCanvasElement,
  mode: FlLayoutMode,
  phase: "idle" | "moving" | "hit",
  layout: SceneLayout | null,
  inFlight: boolean
) {
  canvas.dataset.dtFlMode = mode;
  canvas.dataset.dtFlPhase = phase;
  canvas.dataset.dtFlInFlight = inFlight ? "1" : "0";
  if (layout) {
    canvas.dataset.dtFlId = String(Math.round(layout.id * 100));
    canvas.dataset.dtFlEstMs = String(layout.estMs);
    const hits = [{ id: "target", x: Math.round(layout.target.x), y: Math.round(layout.target.y), w: Math.round(layout.target.w), h: Math.round(layout.target.h) }];
    canvas.dataset.dtHits = JSON.stringify(hits);
  }
}

export default function FittsLawDemo() {
  const reduced = useReducedMotion();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const packRef = useRef<ArtPack | null>(null);
  const layoutRef = useRef<SceneLayout | null>(null);
  const sim = useRef({
    mode: "cramped" as FlLayoutMode,
    phase: "idle" as "idle" | "moving" | "hit",
    cursor: { x: 0, y: 0 },
    moveT: 0,
    moveDur: 1,
    inFlight: false,
    pulse: 0,
  });
  const [mode, setMode] = useState<FlLayoutMode>("cramped");
  const [phase, setPhase] = useState<"idle" | "moving" | "hit">("idle");
  const [status, setStatus] = useState("");
  const [artReady, setArtReady] = useState(false);
  const [canvasCursor, setCanvasCursor] = useState("default");

  useEffect(() => {
    loadArtPack(SLUG).then((pack) => {
      packRef.current = pack;
      setArtReady(pack.ready);
    });
  }, []);

  const syncStatus = useCallback((m: FlLayoutMode, ph: "idle" | "moving" | "hit", inflight: boolean) => {
    const text = deriveFlStatus(m, ph, layoutRef.current, inflight);
    setStatus(text);
  }, []);

  const resetTrial = useCallback(
    (nextMode?: FlLayoutMode) => {
      const m = nextMode ?? sim.current.mode;
      sim.current.mode = m;
      sim.current.phase = "idle";
      sim.current.inFlight = false;
      sim.current.moveT = 0;
      sim.current.pulse = 0;
      if (layoutRef.current) {
        sim.current.cursor.x = layoutRef.current.start.x;
        sim.current.cursor.y = layoutRef.current.start.y;
      }
      setPhase("idle");
      syncStatus(m, "idle", false);
    },
    [syncStatus]
  );

  const beginMove = useCallback(() => {
    const layout = layoutRef.current;
    if (!layout || sim.current.inFlight) return;
    sim.current.phase = "moving";
    sim.current.inFlight = true;
    sim.current.moveT = 0;
    sim.current.moveDur = reduced ? 0.01 : Math.max(0.35, layout.estMs / 1000);
    sim.current.cursor.x = layout.start.x;
    sim.current.cursor.y = layout.start.y;
    setPhase("moving");
    syncStatus(sim.current.mode, "moving", true);
  }, [reduced, syncStatus]);

  const finishHit = useCallback(() => {
    sim.current.phase = "hit";
    sim.current.inFlight = false;
    sim.current.pulse = 1;
    setPhase("hit");
    syncStatus(sim.current.mode, "hit", false);
  }, [syncStatus]);

  const onModeChange = useCallback(
    (m: FlLayoutMode) => {
      setMode(m);
      resetTrial(m);
    },
    [resetTrial]
  );

  const paint = useCallback(() => {
    const c = canvasRef.current;
    const pack = packRef.current;
    if (!c || !pack?.ready) return;
    const ctx = c.getContext("2d");
    if (!ctx) return;
    const dpr = getCanvasDpr();
    const ww = c.width / dpr;
    const hh = c.height / dpr;
    layoutRef.current = layoutScene(ww, hh, sim.current.mode);
    const layout = layoutRef.current;
    if (sim.current.phase === "idle" && !sim.current.inFlight) {
      sim.current.cursor.x = layout.start.x;
      sim.current.cursor.y = layout.start.y;
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, ww, hh);
    drawBackdrop(ctx, pack, ww, hh);
    drawPanel(ctx, layout);
    const poseFile = poseFor(sim.current.phase, sim.current.mode);
    const spr = assetByFile(pack, poseFile);
    let stageUnion: SpriteBounds | null = null;
    if (spr) {
      drawSprite(ctx, spr.img, spr.meta, layout.charX, layout.charFloor, layout.charScale);
      stageUnion = spriteBounds(spr.img, spr.meta, layout.charX, layout.charFloor, layout.charScale);
    }
    if (sim.current.phase === "moving" && sim.current.inFlight) {
      const arc = assetByFile(pack, "fx-path-arc.webp");
      if (arc) {
        const t = sim.current.moveT / sim.current.moveDur;
        const alpha = 0.35 + 0.25 * Math.sin(t * Math.PI);
        ctx.globalAlpha = alpha;
        drawSprite(
          ctx,
          arc.img,
          arc.meta,
          (layout.start.x + layout.target.cx) / 2,
          (layout.start.y + layout.target.cy) / 2 - 20,
          0.55
        );
        ctx.globalAlpha = 1;
      }
    }
    const cursorFx = assetByFile(pack, "fx-cursor.webp");
    if (cursorFx) {
      drawSprite(ctx, cursorFx.img, cursorFx.meta, sim.current.cursor.x, sim.current.cursor.y, 0.38);
    }
    if (sim.current.pulse > 0.02) {
      const ring = assetByFile(pack, "fx-tap-ring.webp");
      if (ring) {
        ctx.globalAlpha = sim.current.pulse;
        drawSprite(
          ctx,
          ring.img,
          ring.meta,
          layout.target.cx,
          layout.target.cy,
          0.35 + (1 - sim.current.pulse) * 0.2
        );
        ctx.globalAlpha = 1;
      }
    }
    publishData(c, sim.current.mode, sim.current.phase, layout, sim.current.inFlight);
    reportStageCharacterMetrics(c, stageUnion, ww, hh);
    syncStatus(sim.current.mode, sim.current.phase, sim.current.inFlight);
  }, [syncStatus]);

  useEffect(() => {
    const c = canvasRef.current;
    if (!c || !artReady) return;
    const resize = () => {
      const dpr = getCanvasDpr();
      const rect = c.getBoundingClientRect();
      const w = Math.max(280, rect.width);
      const h = Math.max(220, rect.height);
      c.width = Math.round(w * dpr);
      c.height = Math.round(h * dpr);
      c.style.width = `${w}px`;
      c.style.height = `${h}px`;
      paint();
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(c);
    let raf = 0;
    const tick = () => {
      const s = sim.current;
      const layout = layoutRef.current;
      if (s.inFlight && layout) {
        s.moveT += reduced ? s.moveDur : 1 / 60;
        const t = Math.min(1, s.moveT / s.moveDur);
        const ease = 1 - (1 - t) ** 3;
        s.cursor.x = layout.start.x + (layout.target.cx - layout.start.x) * ease;
        s.cursor.y = layout.start.y + (layout.target.cy - layout.start.y) * ease;
        if (t >= 1) finishHit();
      }
      if (s.pulse > 0) s.pulse *= 0.9;
      paint();
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
    };
  }, [artReady, paint, reduced, finishHit]);

  const canvasLogicalPoint = useCallback((clientX: number, clientY: number) => {
    const c = canvasRef.current;
    if (!c) return null;
    const r = c.getBoundingClientRect();
    return { x: clientX - r.left, y: clientY - r.top };
  }, []);

  const tapTarget = useCallback(() => {
    if (!sim.current.inFlight) beginMove();
  }, [beginMove]);

  const onCanvasPointerDown = useCallback(
    (e: React.PointerEvent<HTMLCanvasElement>) => {
      const pt = canvasLogicalPoint(e.clientX, e.clientY);
      const layout = layoutRef.current;
      if (!pt || !layout) return;
      const t = layout.target;
      if (pt.x >= t.x && pt.x <= t.x + t.w && pt.y >= t.y && pt.y <= t.y + t.h) {
        e.preventDefault();
        tapTarget();
        if (!reduced) {
          gsap.fromTo(".fl-canvas", { scale: 1 }, { scale: 1.01, duration: 0.1, yoyo: true, repeat: 1 });
        }
      }
    },
    [canvasLogicalPoint, tapTarget, reduced]
  );

  const onCanvasPointerMove = useCallback(
    (e: React.PointerEvent<HTMLCanvasElement>) => {
      const pt = canvasLogicalPoint(e.clientX, e.clientY);
      const layout = layoutRef.current;
      if (!pt || !layout) return;
      const t = layout.target;
      const over = pt.x >= t.x && pt.x <= t.x + t.w && pt.y >= t.y && pt.y <= t.y + t.h;
      setCanvasCursor(over && !sim.current.inFlight ? "pointer" : "default");
    },
    [canvasLogicalPoint]
  );

  return (
    <div className="dt-demo-root fl" ref={wrapRef}>
      <div className="fl-controls" role="group" aria-label="Fitts law layout comparison">
        <fieldset className="fl-modes">
          <legend className="fl-legend">Toolbar layout</legend>
          <label className="fl-radio">
            <input type="radio" name="fl-mode" checked={mode === "cramped"} onChange={() => onModeChange("cramped")} />
            Cramped chrome — tiny distant close
          </label>
          <label className="fl-radio">
            <input type="radio" name="fl-mode" checked={mode === "fitts"} onChange={() => onModeChange("fitts")} />
            Fitts-friendly — large nearby primary
          </label>
        </fieldset>
        <div className="fl-actions">
          <button type="button" onClick={beginMove}>
            Run trial
          </button>
          <button type="button" className="secondary" onClick={() => resetTrial()}>
            Reset
          </button>
        </div>
      </div>
      <canvas
        ref={canvasRef}
        className="fl-canvas"
        style={{ cursor: canvasCursor }}
        aria-label="Fitts law demo: compare pointer travel to a tiny distant control versus a large nearby button. Tap the drawn target or use Run trial."
        onPointerDown={onCanvasPointerDown}
        onPointerMove={onCanvasPointerMove}
        onPointerLeave={() => setCanvasCursor("default")}
      />
      <p className="fl-status" aria-live="polite">
        {status}
      </p>
      <style>{demoChromeCss}{`
        .fl { display: flex; flex-direction: column; gap: 0.55rem; --demo-accent: #2dd4bf; }
        .fl-controls { padding: 0.75rem 1rem; border-radius: 14px; background: rgba(8,20,28,0.88); border: 1px solid rgba(45,212,191,0.35); display: flex; flex-direction: column; gap: 0.65rem; }
        .fl-modes { margin: 0; padding: 0; border: none; }
        .fl-legend { font-size: 0.82rem; color: #94a3b8; padding: 0 0.2rem 0.35rem; margin: 0; }
        .fl-radio { display: flex; align-items: center; gap: 0.45rem; min-height: 44px; font-size: 0.88rem; cursor: pointer; }
        .fl-actions { display: flex; flex-wrap: wrap; gap: 0.5rem; }
        .fl-actions button { flex: 1 1 auto; padding: 0.55rem 0.85rem; border-radius: 10px; border: 1px solid rgba(45,212,191,0.45); background: rgba(15,40,48,0.9); color: #ecfdf5; cursor: pointer; }
        .fl-actions button.secondary { border-color: rgba(148,163,184,0.35); color: #cbd5e1; }
        .fl-status { margin: 0; font-size: 0.88rem; line-height: 1.45; color: #cbd5e1; min-height: 2.9em; max-height: 2.9em; overflow: hidden; }
        .fl-canvas { width: 100%; max-width: 100%; height: min(46vw, 400px); min-height: 280px; border-radius: 18px; border: 2px solid rgba(45,212,191,0.4); box-shadow: 0 24px 64px rgba(13,148,136,0.25); background: #0c1220; touch-action: manipulation; }
        @media (max-width: 559px) {
          .fl-controls { padding: 0.5rem 0.65rem; }
          .fl-radio { font-size: 0.82rem; }
          .fl-canvas { height: min(58vw, 268px); min-height: 220px; }
        }
        @media (max-width: 389px) {
          .fl-status { min-height: 4.35em; max-height: 4.35em; }
        }
      `}</style>
    </div>
  );
}