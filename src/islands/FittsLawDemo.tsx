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

/** Minimum primary control height (matches HIG / page copy). */
export const MIN_FITTS_SAVE_HEIGHT_PX = 44;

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

type PanelChrome = {
  barH: number;
  headerH: number;
  rowsTop: number;
  rowCount: number;
  rowH: number;
  rowGap: number;
  thumbStripH: number;
  titleY: number;
  listBottom: number;
};

type SceneLayout = {
  mode: FlLayoutMode;
  start: { x: number; y: number };
  target: TargetRect;
  panel: { x: number; y: number; w: number; h: number };
  chrome: PanelChrome;
  charX: number;
  charFloor: number;
  charScale: number;
  id: number;
  estMs: number;
};

function layoutScene(ww: number, hh: number, mode: FlLayoutMode): SceneLayout {
  const barH = Math.round(Math.min(28, hh * 0.1));
  const headerH = 28;
  const thumbStripH = mode === "fitts" ? 26 : 0;
  const panelW = Math.min(Math.max(ww * 0.54, 148), 272);
  const panelY = Math.max(8, hh * 0.13);
  const panelHMin = mode === "fitts" ? 172 : 128;
  const panelH = Math.min(hh - panelY - 8, Math.max(panelHMin, hh * (mode === "fitts" ? 0.54 : 0.5)));
  const panelX = Math.max(8, Math.min(ww - panelW - 6, ww * 0.34));

  const titleY = panelY + barH + headerH * 0.52;
  const rowsTop = panelY + barH + headerH + 6;
  const footerPad = thumbStripH + 6;
  const actionBandH =
    mode === "fitts" ? Math.max(MIN_FITTS_SAVE_HEIGHT_PX + 8, Math.min(58, panelH * 0.24)) : 0;
  const listBottom = panelY + panelH - footerPad - actionBandH;
  const listH = Math.max(0, listBottom - rowsTop);
  const rowGap = 4;
  let rowCount = listH >= 72 ? 3 : listH >= 44 ? 2 : listH >= 18 ? 1 : 0;
  const rowH = rowCount > 0 ? Math.max(14, Math.min(24, Math.floor((listH - rowGap * (rowCount - 1)) / rowCount))) : 0;

  const closeSize = Math.max(18, Math.min(24, ww * 0.055));
  const cramped: TargetRect = {
    w: closeSize,
    h: closeSize,
    x: panelX + panelW - closeSize - 8,
    y: panelY + barH + (headerH - closeSize) / 2,
    cx: 0,
    cy: 0,
  };
  cramped.cx = cramped.x + cramped.w / 2;
  cramped.cy = cramped.y + cramped.h / 2;

  const saveW = Math.min(panelW - 20, Math.max(MIN_FITTS_SAVE_HEIGHT_PX + 12, ww * 0.22));
  const saveH =
    mode === "fitts"
      ? Math.max(MIN_FITTS_SAVE_HEIGHT_PX, Math.min(actionBandH - 6, 50))
      : MIN_FITTS_SAVE_HEIGHT_PX;
  const saveY = listBottom + Math.max(2, (actionBandH - saveH) / 2);
  const fitts: TargetRect = {
    w: saveW,
    h: saveH,
    x: panelX + (panelW - saveW) / 2,
    y: saveY,
    cx: 0,
    cy: 0,
  };
  fitts.cx = fitts.x + fitts.w / 2;
  fitts.cy = fitts.y + fitts.h / 2;

  const start = {
    x: panelX + panelW * 0.5,
    y: panelY + panelH - (thumbStripH > 0 ? thumbStripH * 0.55 : 14),
  };

  const target = mode === "cramped" ? cramped : fitts;
  const dist = Math.hypot(target.cx - start.x, target.cy - start.y);
  const id = fittsIndex(dist, target.w);
  const charScale = Math.min(0.62, (hh * 0.32) / 244, (ww * 0.34) / 296);
  const anchorX = 105;
  const charX = Math.max(anchorX * charScale + 10, ww * 0.14);

  return {
    mode,
    start,
    target,
    panel: { x: panelX, y: panelY, w: panelW, h: panelH },
    chrome: { barH, headerH, rowsTop, rowCount, rowH, rowGap, thumbStripH, titleY, listBottom },
    charX,
    charFloor: hh * 0.93,
    charScale,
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
  const idStr = (Math.round(layout.id * 100) / 100).toFixed(1);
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
  if (phase === "hit") return "user-relieved.webp";
  if (phase === "moving") return "user-reach.webp";
  return "user-calm.webp";
}

/** Tip on the target edge facing the approach so the pointer body stays off the label. */
function pointerTipTowardTarget(target: TargetRect, from: { x: number; y: number }) {
  const dx = target.cx - from.x;
  const dy = target.cy - from.y;
  const len = Math.hypot(dx, dy) || 1;
  const ux = dx / len;
  const uy = dy / len;
  const inset = Math.min(target.w, target.h) * 0.46;
  return { x: target.cx - ux * inset, y: target.cy - uy * inset };
}

/** Simple vector pointer (no bullseye) — tip at (tipX, tipY) pointing from `from`. */
function drawCanvasPointer(
  ctx: CanvasRenderingContext2D,
  tipX: number,
  tipY: number,
  fromX: number,
  fromY: number
) {
  const ang = Math.atan2(tipY - fromY, tipX - fromX);
  const len = Math.min(18, Math.hypot(tipX - fromX, tipY - fromY) * 0.12 + 12);
  ctx.save();
  ctx.translate(tipX, tipY);
  ctx.rotate(ang);
  ctx.fillStyle = "#f0fdfa";
  ctx.strokeStyle = "#0f766e";
  ctx.lineWidth = 1.35;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(-len, -len * 0.42);
  ctx.lineTo(-len * 0.62, 0);
  ctx.lineTo(-len, len * 0.42);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.restore();
}

function drawHitPulse(ctx: CanvasRenderingContext2D, target: TargetRect, pulse: number) {
  if (pulse <= 0.02) return;
  ctx.save();
  ctx.strokeStyle = `rgba(45,212,191,${pulse * 0.75})`;
  ctx.lineWidth = 2;
  roundRect(ctx, target.x - 2, target.y - 2, target.w + 4, target.h + 4, 8);
  ctx.stroke();
  ctx.restore();
}

function drawBackdrop(ctx: CanvasRenderingContext2D, pack: ArtPack, ww: number, hh: number) {
  const bg = assetByFile(pack, "bg-1-desk.webp");
  if (!bg) return;
  const scale = Math.max(ww / bg.img.width, hh / bg.img.height) * 1.04;
  const dw = bg.img.width * scale;
  const dh = bg.img.height * scale;
  ctx.drawImage(bg.img, (ww - dw) / 2, hh - dh, dw, dh);
}

function fitLabelFont(ctx: CanvasRenderingContext2D, label: string, maxW: number, maxH: number) {
  let size = Math.min(maxH * 0.42, maxW * 0.22);
  size = Math.max(9, size);
  ctx.font = `700 ${size}px system-ui,sans-serif`;
  while (size > 8 && ctx.measureText(label).width > maxW * 0.85) {
    size -= 1;
    ctx.font = `700 ${size}px system-ui,sans-serif`;
  }
}

function drawTargetControl(ctx: CanvasRenderingContext2D, layout: SceneLayout) {
  const { target, mode } = layout;
  const isClose = mode === "cramped";
  const label = isClose ? "×" : "Save";
  ctx.fillStyle = isClose ? "rgba(251,113,133,0.95)" : "rgba(45,212,191,0.96)";
  roundRect(ctx, target.x, target.y, target.w, target.h, isClose ? 6 : 11);
  ctx.fill();
  ctx.strokeStyle = isClose ? "rgba(127,29,29,0.55)" : "rgba(13,94,88,0.65)";
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.fillStyle = isClose ? "#fff7f7" : "#042f2e";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  if (isClose) {
    ctx.font = `700 ${Math.min(target.w * 0.75, target.h * 0.75)}px system-ui,sans-serif`;
    ctx.fillText(label, target.cx, target.cy + 1);
  } else {
    fitLabelFont(ctx, label, target.w, target.h);
    ctx.fillText(label, target.cx, target.cy + 1);
  }
}

function drawPanel(ctx: CanvasRenderingContext2D, layout: SceneLayout) {
  const { panel, mode, chrome: ch } = layout;
  const px = panel.x;
  const py = panel.y;
  const pw = panel.w;
  const ph = panel.h;
  const r = 18;

  ctx.fillStyle = "#0b1220";
  roundRect(ctx, px - 3, py - 3, pw + 6, ph + 6, r + 4);
  ctx.fill();
  ctx.strokeStyle = "rgba(148,163,184,0.35)";
  ctx.lineWidth = 2;
  roundRect(ctx, px - 3, py - 3, pw + 6, ph + 6, r + 4);
  ctx.stroke();

  const screenGrad = ctx.createLinearGradient(px, py, px, py + ph);
  screenGrad.addColorStop(0, "#1e293b");
  screenGrad.addColorStop(1, "#0f172a");
  ctx.fillStyle = screenGrad;
  roundRect(ctx, px, py, pw, ph, r);
  ctx.fill();

  ctx.save();
  roundRect(ctx, px, py, pw, ph, r);
  ctx.clip();

  const barH = ch.barH;
  ctx.fillStyle = "rgba(15,23,42,0.9)";
  roundRect(ctx, px, py, pw, barH, r);
  ctx.fill();
  ctx.fillRect(px, py + barH - r, pw, r);

  ctx.fillStyle = "#94a3b8";
  ctx.beginPath();
  ctx.arc(px + 14, py + barH * 0.5, 2.5, 0, Math.PI * 2);
  ctx.arc(px + 22, py + barH * 0.5, 2.5, 0, Math.PI * 2);
  ctx.arc(px + 30, py + barH * 0.5, 2.5, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = "rgba(45,212,191,0.85)";
  roundRect(ctx, px + pw - 42, py + barH * 0.35, 28, 5, 3);
  ctx.fill();

  const headerH = ch.headerH;
  ctx.strokeStyle = "rgba(51,65,85,0.9)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(px + 8, py + barH + headerH);
  ctx.lineTo(px + pw - 8, py + barH + headerH);
  ctx.stroke();

  ctx.fillStyle = "rgba(148,163,184,0.55)";
  ctx.beginPath();
  ctx.moveTo(px + 12, py + barH + 12);
  ctx.lineTo(px + 18, py + barH + 18);
  ctx.lineTo(px + 12, py + barH + 18);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = "#e2e8f0";
  ctx.font = "600 11px system-ui,sans-serif";
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillText("Edit draft", px + 24, ch.titleY);

  for (let i = 0; i < ch.rowCount; i++) {
    const ry = ch.rowsTop + i * (ch.rowH + ch.rowGap);
    if (ry + ch.rowH > ch.listBottom) break;
    ctx.fillStyle = "rgba(30,41,59,0.85)";
    roundRect(ctx, px + 10, ry, pw - 20, ch.rowH, 7);
    ctx.fill();
    const icon = Math.min(12, ch.rowH - 6);
    ctx.fillStyle = mode === "fitts" && i === ch.rowCount - 1 ? "rgba(45,212,191,0.35)" : "rgba(251,146,60,0.32)";
    roundRect(ctx, px + 15, ry + (ch.rowH - icon) / 2, icon, icon, 4);
    ctx.fill();
    ctx.fillStyle = "rgba(203,213,225,0.7)";
    const barW = Math.max(24, pw * (0.42 - i * 0.04));
    roundRect(ctx, px + 15 + icon + 6, ry + ch.rowH / 2 - 3, barW, 6, 3);
    ctx.fill();
  }

  drawTargetControl(ctx, layout);

  if (mode === "fitts" && ch.thumbStripH > 0) {
    const stripY = py + ph - ch.thumbStripH - 2;
    ctx.fillStyle = "rgba(45,212,191,0.12)";
    roundRect(ctx, px + 8, stripY, pw - 16, ch.thumbStripH, 7);
    ctx.fill();
    ctx.fillStyle = "rgba(94,234,212,0.78)";
    ctx.font = "500 9px system-ui,sans-serif";
    ctx.textAlign = "left";
    ctx.fillText("Thumb reach zone", px + 14, stripY + ch.thumbStripH * 0.62);
  }

  ctx.restore();
}

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  radius: number
) {
  const rr = Math.min(radius, w / 2, h / 2);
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
    const hits = [
      {
        id: "target",
        x: Math.round(layout.target.x),
        y: Math.round(layout.target.y),
        w: Math.round(layout.target.w),
        h: Math.round(layout.target.h),
      },
    ];
    canvas.dataset.dtHits = JSON.stringify(hits);
  }
}

export default function FittsLawDemo() {
  const reduced = useReducedMotion();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const packRef = useRef<ArtPack | null>(null);
  const layoutRef = useRef<SceneLayout | null>(null);
  /** Frozen layout for the current pointer trial so ID/hits do not drift mid-flight. */
  const moveLayoutRef = useRef<SceneLayout | null>(null);
  const statusElRef = useRef<HTMLParagraphElement>(null);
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
    // Keep aria-live text in sync with canvas dataset on the same frame (demo-gate invariant).
    if (statusElRef.current) statusElRef.current.textContent = text;
  }, []);

  const resetTrial = useCallback(
    (nextMode?: FlLayoutMode) => {
      const m = nextMode ?? sim.current.mode;
      sim.current.mode = m;
      sim.current.phase = "idle";
      sim.current.inFlight = false;
      sim.current.moveT = 0;
      sim.current.pulse = 0;
      moveLayoutRef.current = null;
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
    moveLayoutRef.current = layout;
    sim.current.cursor.x = layout.start.x;
    sim.current.cursor.y = layout.start.y;
    setPhase("moving");
    syncStatus(sim.current.mode, "moving", true);
  }, [reduced, syncStatus]);

  const finishHit = useCallback(() => {
    const layout = layoutRef.current;
    sim.current.phase = "hit";
    sim.current.inFlight = false;
    moveLayoutRef.current = null;
    sim.current.pulse = 1;
    if (layout) {
      const tip = pointerTipTowardTarget(layout.target, layout.start);
      sim.current.cursor.x = tip.x;
      sim.current.cursor.y = tip.y;
    }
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
    const freshLayout = layoutScene(ww, hh, sim.current.mode);
    const layout =
      sim.current.inFlight && moveLayoutRef.current ? moveLayoutRef.current : freshLayout;
    layoutRef.current = layout;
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
        const alpha = 0.32 + 0.22 * Math.sin(t * Math.PI);
        ctx.globalAlpha = alpha;
        drawSprite(
          ctx,
          arc.img,
          arc.meta,
          (layout.start.x + layout.target.cx) / 2,
          (layout.start.y + layout.target.cy) / 2 - 16,
          Math.min(0.42, ww / 680)
        );
        ctx.globalAlpha = 1;
      }
    }
    const tipX = sim.current.cursor.x;
    const tipY = sim.current.cursor.y;
    drawCanvasPointer(ctx, tipX, tipY, layout.start.x, layout.start.y);
    drawHitPulse(ctx, layout.target, sim.current.pulse);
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
        const endTip = pointerTipTowardTarget(layout.target, layout.start);
        s.cursor.x = layout.start.x + (endTip.x - layout.start.x) * ease;
        s.cursor.y = layout.start.y + (endTip.y - layout.start.y) * ease;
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
      <p ref={statusElRef} className="fl-status" aria-live="polite" />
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