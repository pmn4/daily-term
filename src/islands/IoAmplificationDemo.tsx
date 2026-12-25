import { useCallback, useEffect, useRef, useState } from "react";
import { useReducedMotion } from "motion/react";
import { demoChromeCss } from "./demo-chrome";
import { getCanvasDpr } from "../lib/canvas-dpr";
import {
  assetByFile,
  drawArtSkeleton,
  drawSprite,
  loadArtPack,
  reportStageCharacterMetrics,
  spriteBounds,
  type ArtPack,
  type SpriteBounds,
} from "./art-pack";

const SLUG = "io-amplification";
const LOGICAL_OPS = 1;
/** Each related row becomes its own round-trip in the naive path. */
const CHILD_ROWS = 12;
const PHYSICAL_N_PLUS_ONE = 1 + CHILD_ROWS;
const PHYSICAL_BATCHED = 2;

export type IaMode = "n-plus-one" | "batched";
export type IaPhase = "idle" | "running" | "done";

type HitRect = { id: string; x: number; y: number; w: number; h: number };

export function physicalForMode(mode: IaMode): number {
  return mode === "n-plus-one" ? PHYSICAL_N_PLUS_ONE : PHYSICAL_BATCHED;
}

export function deriveIoAmpStatus(
  mode: IaMode,
  phase: IaPhase,
  logical: number,
  physical: number,
  animPhysical: number
): string {
  const path = mode === "n-plus-one" ? "N+1 lazy load" : "Batched / JOIN";
  const shown = phase === "running" ? animPhysical : physical;
  if (phase === "idle") {
    return `${path} — one logical read (Get order + lines). Tap Run to count physical I/O.`;
  }
  if (phase === "running") {
    return `${path} — fan-out in flight: ${logical} logical → ${shown} physical I/O so far…`;
  }
  const amp = physical / Math.max(1, logical);
  if (mode === "n-plus-one" && physical > logical) {
    return `${path} — done: ${logical} logical → ${physical} physical I/O (${amp.toFixed(0)}× amplification).`;
  }
  if (mode === "batched") {
    return `${path} — done: ${logical} logical → ${physical} physical I/O (index + data page).`;
  }
  return `${path} — done: ${logical} logical → ${physical} physical.`;
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  const ww = Math.max(0, w);
  const hh = Math.max(0, h);
  if (ww < 1 || hh < 1) return;
  const rr = Math.max(0, Math.min(r, ww / 2, hh / 2));
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + ww, y, x + ww, y + hh, rr);
  ctx.arcTo(x + ww, y + hh, x, y + hh, rr);
  ctx.arcTo(x, y + hh, x, y, rr);
  ctx.arcTo(x, y, x + ww, y, rr);
  ctx.closePath();
}

type SceneLayout = {
  hits: HitRect[];
  margin: number;
  tabY: number;
  tabH: number;
  tabW: number;
  panelTop: number;
  panelH: number;
  panelLeft: number;
  panelW: number;
  floorY: number;
  charX: number;
  rackLeft: number;
  runBtn: HitRect;
  resetBtn: HitRect;
};

function layoutScene(w: number, h: number): SceneLayout {
  const margin = Math.max(8, w * 0.03);
  const tabH = Math.max(44, Math.min(50, h * 0.11));
  const tabY = margin;
  const tabGap = 6;
  const tabW = Math.max(76, (w - margin * 2 - tabGap) / 2);
  const panelTop = tabY + tabH + 8;
  const panelBottom = h - margin;
  const panelH = Math.max(100, panelBottom - panelTop);
  const panelLeft = margin;
  const panelW = w - margin * 2;
  const floorY = panelBottom - 6;
  const charX = panelLeft + Math.min(panelW * 0.2, 78);
  const rackLeft = panelLeft + panelW * 0.48;
  const btnH = Math.max(40, Math.min(44, h * 0.1));
  const btnW = Math.max(72, (panelW - 12) / 2);
  const runBtn: HitRect = {
    id: "run-query",
    x: panelLeft,
    y: panelTop + 6,
    w: btnW,
    h: btnH,
  };
  const resetBtn: HitRect = {
    id: "reset",
    x: panelLeft + btnW + 8,
    y: panelTop + 6,
    w: btnW,
    h: btnH,
  };
  const hits: HitRect[] = [
    { id: "tab-n-plus-one", x: margin, y: tabY, w: tabW, h: tabH },
    { id: "tab-batched", x: margin + tabW + tabGap, y: tabY, w: tabW, h: tabH },
    runBtn,
    resetBtn,
  ];
  return {
    hits,
    margin,
    tabY,
    tabH,
    tabW,
    panelTop,
    panelH,
    panelLeft,
    panelW,
    floorY,
    charX,
    rackLeft,
    runBtn,
    resetBtn,
  };
}

function drawTabs(ctx: CanvasRenderingContext2D, mode: IaMode, layout: SceneLayout, compact: boolean) {
  const modes: IaMode[] = ["n-plus-one", "batched"];
  const labels: Record<IaMode, string[]> = {
    "n-plus-one": compact ? ["N+1", "lazy"] : ["N+1 lazy", "load"],
    batched: compact ? ["Batched", "JOIN"] : ["Batched", "JOIN"],
  };
  modes.forEach((m, i) => {
    const x = layout.margin + i * (layout.tabW + 6);
    const active = mode === m;
    ctx.fillStyle = active ? "rgba(45,212,191,0.85)" : "rgba(30,41,59,0.95)";
    if (m === "n-plus-one" && active) ctx.fillStyle = "rgba(251,146,60,0.88)";
    roundRect(ctx, x, layout.tabY, layout.tabW, layout.tabH, 8);
    ctx.fill();
    ctx.strokeStyle = active ? "rgba(240,253,250,0.9)" : "rgba(148,163,184,0.55)";
    ctx.lineWidth = active ? 2 : 1.5;
    ctx.stroke();
    ctx.fillStyle = active ? "#ecfeff" : "#cbd5e1";
    const fontPx = compact ? 10 : 12;
    ctx.font = `600 ${fontPx}px system-ui,sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    const lines = labels[m];
    const midY = layout.tabY + layout.tabH / 2;
    if (lines.length === 1) ctx.fillText(lines[0], x + layout.tabW / 2, midY);
    else {
      ctx.fillText(lines[0], x + layout.tabW / 2, midY - fontPx * 0.55);
      ctx.fillText(lines[1], x + layout.tabW / 2, midY + fontPx * 0.65);
    }
  });
}

function drawBtn(
  ctx: CanvasRenderingContext2D,
  rect: HitRect,
  label: string,
  accent: string,
  disabled?: boolean
) {
  ctx.fillStyle = disabled ? "rgba(51,65,85,0.9)" : accent;
  roundRect(ctx, rect.x, rect.y, rect.w, rect.h, 8);
  ctx.fill();
  ctx.strokeStyle = disabled ? "rgba(100,116,139,0.5)" : "rgba(240,253,250,0.75)";
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.fillStyle = disabled ? "#94a3b8" : "#f0fdfa";
  ctx.font = "600 12px system-ui,sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(label, rect.x + rect.w / 2, rect.y + rect.h / 2);
}

function rackSlots(layout: SceneLayout, count: number) {
  const cols = 4;
  const rows = Math.ceil(count / cols);
  const areaW = layout.panelLeft + layout.panelW - layout.rackLeft - 8;
  const areaTop = layout.panelTop + 52;
  const areaH = layout.floorY - areaTop - 12;
  const gap = 6;
  const cellW = (areaW - gap * (cols - 1)) / cols;
  const cellH = (areaH - gap * (rows - 1)) / rows;
  const slots: { x: number; y: number; w: number; h: number }[] = [];
  for (let i = 0; i < count; i++) {
    const col = i % cols;
    const row = Math.floor(i / cols);
    slots.push({
      x: layout.rackLeft + col * (cellW + gap) + cellW / 2,
      y: areaTop + row * (cellH + gap) + cellH / 2,
      w: cellW * 0.82,
      h: cellH * 0.72,
    });
  }
  return slots;
}

function drawRacks(
  ctx: CanvasRenderingContext2D,
  layout: SceneLayout,
  activeCount: number,
  pulse: number,
  pack: ArtPack | null
) {
  const slots = rackSlots(layout, CHILD_ROWS);
  const fanFx = pack ? assetByFile(pack, "fx-fanout.webp") : null;
  slots.forEach((slot, i) => {
    const lit = i < activeCount;
    ctx.fillStyle = lit ? "rgba(251,146,60,0.92)" : "rgba(15,23,42,0.88)";
    roundRect(ctx, slot.x - slot.w / 2, slot.y - slot.h / 2, slot.w, slot.h, 4);
    ctx.fill();
    ctx.strokeStyle = lit ? "rgba(254,215,170,0.9)" : "rgba(51,65,85,0.9)";
    ctx.lineWidth = lit ? 2 : 1;
    ctx.stroke();
    if (lit && fanFx) {
      const s = (slot.h * 1.4) / Math.max(fanFx.img.width, fanFx.img.height);
      ctx.save();
      ctx.globalAlpha = 0.35 + 0.25 * Math.sin(pulse + i * 0.4);
      drawSprite(ctx, fanFx.img, fanFx.meta, slot.x, slot.y - slot.h * 0.2, s * 0.35);
      ctx.restore();
    }
  });
}

function drawHud(
  ctx: CanvasRenderingContext2D,
  layout: SceneLayout,
  logical: number,
  physical: number
) {
  const label = `LOGICAL ${logical}   PHYSICAL ${physical}`;
  ctx.font = "bold 12px ui-monospace, monospace";
  const pad = 8;
  const tw = ctx.measureText(label).width + pad * 2;
  const h = 26;
  const left = Math.min(layout.panelLeft + layout.panelW - tw - 4, layout.rackLeft);
  const top = layout.panelTop + layout.panelH - h - 8;
  ctx.fillStyle = "rgba(6,16,24,0.92)";
  roundRect(ctx, left, top, tw, h, 6);
  ctx.fill();
  ctx.strokeStyle = "rgba(45,212,191,0.45)";
  ctx.stroke();
  ctx.fillStyle = "#ccfbf1";
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  ctx.fillText(label, left + pad, top + 18);
}

function engineerPose(mode: IaMode, phase: IaPhase, activeDisks: number): string {
  if (phase === "running" && mode === "n-plus-one" && activeDisks > 4) return "swarm";
  if (phase === "running") return "point";
  if (phase === "done" && mode === "batched") return "relief";
  if (phase === "done" && mode === "n-plus-one") return "swarm";
  return "idle";
}

export default function IoAmplificationDemo() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const statusElRef = useRef<HTMLParagraphElement>(null);
  const packRef = useRef<ArtPack | null>(null);
  const hitsRef = useRef<HitRect[]>([]);
  const pulseRef = useRef(0);
  const timersRef = useRef<number[]>([]);
  const [artReady, setArtReady] = useState(false);
  const [mode, setMode] = useState<IaMode>("n-plus-one");
  const [phase, setPhase] = useState<IaPhase>("idle");
  const modeRef = useRef(mode);
  const phaseRef = useRef(phase);
  const [animPhysical, setAnimPhysical] = useState(0);
  const animPhysicalRef = useRef(0);
  const reduced = useReducedMotion() ?? false;

  const physical = physicalForMode(mode);

  const clearTimers = useCallback(() => {
    for (const id of timersRef.current) window.clearTimeout(id);
    timersRef.current = [];
  }, []);

  const reset = useCallback(() => {
    clearTimers();
    setPhase("idle");
    phaseRef.current = "idle";
    setAnimPhysical(0);
    animPhysicalRef.current = 0;
  }, [clearTimers]);

  const selectMode = useCallback(
    (next: IaMode) => {
      modeRef.current = next;
      setMode(next);
      reset();
    },
    [reset]
  );

  const runQuery = useCallback(() => {
    if (phaseRef.current === "running") return;
    clearTimers();
    setPhase("running");
    phaseRef.current = "running";
    setAnimPhysical(0);
    animPhysicalRef.current = 0;
    const target = physicalForMode(modeRef.current);
    const steps = modeRef.current === "n-plus-one" ? target : target;
    const gap = reduced ? 80 : 220;
    for (let i = 1; i <= steps; i++) {
      const id = window.setTimeout(() => {
        animPhysicalRef.current = i;
        setAnimPhysical(i);
        if (i >= target) {
          setPhase("done");
          phaseRef.current = "done";
        }
      }, gap * i);
      timersRef.current.push(id);
    }
  }, [clearTimers, reduced]);

  useEffect(() => {
    modeRef.current = mode;
  }, [mode]);
  useEffect(() => {
    phaseRef.current = phase;
  }, [phase]);
  useEffect(() => () => clearTimers(), [clearTimers]);

  useEffect(() => {
    let cancelled = false;
    loadArtPack(SLUG).then((pack) => {
      if (cancelled) return;
      packRef.current = pack;
      setArtReady(true);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const paint = useCallback(() => {
    const c = canvasRef.current;
    const pack = packRef.current;
    if (!c) return;
    const ctx = c.getContext("2d");
    if (!ctx) return;
    const ww = c.clientWidth;
    const hh = c.clientHeight;
    if (ww < 2) return;
    const dpr = getCanvasDpr();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, c.width, c.height);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    if (!pack?.ready) {
      drawArtSkeleton(ctx, ww, hh, "#2dd4bf");
      reportStageCharacterMetrics(c, null, ww, hh);
      return;
    }

    const layout = layoutScene(ww, hh);
    hitsRef.current = layout.hits;
    const compact = ww < 400;
    const phaseNow = phaseRef.current;
    const modeNow = modeRef.current;
    const physTarget = physicalForMode(modeNow);
    const shownPhysical = phaseNow === "running" ? animPhysicalRef.current : phaseNow === "done" ? physTarget : 0;
    const activeDisks =
      modeNow === "n-plus-one" ? Math.max(0, Math.min(CHILD_ROWS, shownPhysical - 1)) : Math.min(1, shownPhysical);

    const bg = assetByFile(pack, "bg-1-vault.webp");
    if (bg) {
      const scale = Math.max(ww / bg.img.width, hh / bg.img.height) * 1.02;
      const dw = bg.img.width * scale;
      const dh = bg.img.height * scale;
      ctx.drawImage(bg.img, (ww - dw) / 2, hh - dh, dw, dh);
    }

    ctx.fillStyle = "rgba(8,15,28,0.55)";
    roundRect(ctx, layout.panelLeft, layout.panelTop, layout.panelW, layout.panelH, 12);
    ctx.fill();

    drawTabs(ctx, modeNow, layout, compact);
    const running = phaseNow === "running";
    drawBtn(ctx, layout.runBtn, running ? "Running…" : "Run query", "rgba(13,148,136,0.92)", running);
    drawBtn(ctx, layout.resetBtn, "Reset", "rgba(30,41,59,0.95)");

    drawRacks(ctx, layout, activeDisks, pulseRef.current, pack);

    const logicalCube = assetByFile(pack, "fx-logical-cube.webp");
    if (logicalCube && phaseNow !== "idle") {
      const s = (layout.panelH * 0.12) / logicalCube.img.height;
      drawSprite(ctx, logicalCube.img, logicalCube.meta, layout.charX + 40, layout.floorY - layout.panelH * 0.55, s);
    }
    const batchedFx = assetByFile(pack, "fx-batched.webp");
    if (batchedFx && modeNow === "batched" && phaseNow === "done") {
      const s = (layout.panelH * 0.14) / batchedFx.img.height;
      drawSprite(ctx, batchedFx.img, batchedFx.meta, layout.rackLeft + 20, layout.floorY - layout.panelH * 0.5, s);
    }

    const pose = engineerPose(modeNow, phaseNow, activeDisks);
    const eng = assetByFile(pack, `engineer-${pose}.webp`) ?? assetByFile(pack, "engineer-idle.webp");
    let charBounds: SpriteBounds | null = null;
    if (eng) {
      let scale = (hh * 0.36) / eng.img.height;
      const minScale = (hh * 0.22) / eng.img.height;
      for (let i = 0; i < 12; i++) {
        const b = spriteBounds(eng.img, eng.meta, layout.charX, layout.floorY, scale);
        if (b.right < layout.rackLeft - 8 && b.bottom <= layout.floorY + 2 && b.top >= layout.panelTop + 48) break;
        scale = Math.max(minScale, scale * 0.9);
      }
      drawSprite(ctx, eng.img, eng.meta, layout.charX, layout.floorY, scale);
      charBounds = spriteBounds(eng.img, eng.meta, layout.charX, layout.floorY, scale);
    }
    reportStageCharacterMetrics(c, charBounds, ww, hh);

    drawHud(ctx, layout, LOGICAL_OPS, shownPhysical);

    const statusNow = deriveIoAmpStatus(modeNow, phaseNow, LOGICAL_OPS, physTarget, animPhysicalRef.current);
    if (statusElRef.current) statusElRef.current.textContent = statusNow;

    c.dataset.dtIaMode = modeNow;
    c.dataset.dtIaPhase = phaseNow;
    c.dataset.dtIaLogical = String(LOGICAL_OPS);
    c.dataset.dtIaPhysical = String(phaseNow === "idle" ? 0 : shownPhysical);
    c.dataset.dtIaTarget = String(physTarget);
    c.dataset.dtIaStatus = statusNow;
    c.dataset.dtHits = JSON.stringify(hitsRef.current);
  }, [artReady, mode, phase, animPhysical]);

  useEffect(() => {
    const c = canvasRef.current;
    if (!c) return;
    let backingW = 0;
    let backingH = 0;
    const resize = () => {
      const r = c.getBoundingClientRect();
      if (r.width < 2 || r.height < 2) return;
      const dpr = getCanvasDpr();
      const nextW = Math.round(r.width * dpr);
      const nextH = Math.round(r.height * dpr);
      if (nextW !== backingW || nextH !== backingH) {
        c.width = nextW;
        c.height = nextH;
        backingW = nextW;
        backingH = nextH;
      }
      paint();
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(c);
    let raf = 0;
    const tick = () => {
      pulseRef.current += reduced ? 0.03 : 0.08;
      paint();
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
    };
  }, [paint, reduced]);

  const hitTest = useCallback((clientX: number, clientY: number) => {
    const c = canvasRef.current;
    if (!c) return null;
    const rect = c.getBoundingClientRect();
    const x = clientX - rect.left;
    const y = clientY - rect.top;
    for (const h of hitsRef.current) {
      if (x >= h.x && x <= h.x + h.w && y >= h.y && y <= h.y + h.h) return h.id;
    }
    return null;
  }, []);

  const onPointer = useCallback(
    (clientX: number, clientY: number) => {
      const id = hitTest(clientX, clientY);
      if (id === "tab-n-plus-one") selectMode("n-plus-one");
      if (id === "tab-batched") selectMode("batched");
      if (id === "run-query") runQuery();
      if (id === "reset") reset();
    },
    [hitTest, reset, runQuery, selectMode]
  );

  return (
    <div className="dt-demo-root ia">
      <p className="ia-status" ref={statusElRef} aria-live="polite" />
      <canvas
        ref={canvasRef}
        className="ia-canvas"
        aria-label="I/O amplification simulation: compare N+1 lazy loading versus batched reads"
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          onPointer(e.clientX, e.clientY);
        }}
      />
      <style>{demoChromeCss}{`
        .ia { display: flex; flex-direction: column; gap: 0.5rem; --demo-accent: #2dd4bf; }
        .ia-status { margin: 0; order: -1; font-size: 0.86rem; line-height: 1.45; color: #cbd5e1; min-height: calc(3 * 1.45em); }
        .ia-canvas { width: 100%; max-width: 100%; height: min(52vw, 420px); min-height: 300px; border-radius: 18px; border: 2px solid rgba(45,212,191,0.42); box-shadow: 0 24px 64px rgba(15,118,110,0.22); background: #060d14; touch-action: manipulation; cursor: pointer; }
        @media (max-width: 559px) {
          .ia-status { font-size: 0.8rem; }
          .ia-canvas { height: min(62vw, 300px); min-height: 260px; }
        }
      `}</style>
    </div>
  );
}