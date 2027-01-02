import { useCallback, useEffect, useRef, useState } from "react";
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

const SLUG = "doherty-threshold";
const THRESHOLD_MS = 400;
const ACTIONS = 5;
const SNAPPY_MS = 160;
const SLOW_MS = 780;

export type DtMode = "snappy" | "sluggish";
export type DtPhase = "idle" | "running" | "done";

type HitRect = { id: string; x: number; y: number; w: number; h: number };

export function latencyForMode(mode: DtMode): number {
  return mode === "snappy" ? SNAPPY_MS : SLOW_MS;
}

export function deriveDtStatus(
  mode: DtMode,
  phase: DtPhase,
  step: number,
  waitMs: number,
  totalWaitMs: number,
  inWait: boolean
): string {
  const path = mode === "snappy" ? "Under ~400 ms" : "Over ~400 ms";
  if (phase === "idle") {
    return `${path} — ${ACTIONS} quick UI saves in a row. Tap Run sprint to clock response time and flow.`;
  }
  if (phase === "running") {
    const lat = latencyForMode(mode);
    const cur = Math.min(ACTIONS, Math.max(1, step + (inWait ? 1 : 0)));
    if (inWait) {
      return `${path} — waiting on server: action ${cur}/${ACTIONS}, response target ${lat} ms (threshold ${THRESHOLD_MS} ms)…`;
    }
    return `${path} — action ${step}/${ACTIONS} acknowledged; ${totalWaitMs} ms waiting so far this sprint…`;
  }
  const lat = latencyForMode(mode);
  const under = lat < THRESHOLD_MS;
  if (under) {
    return `${path} — done: ${ACTIONS} actions, ${totalWaitMs} ms total wait — inside the Doherty threshold, flow held.`;
  }
  return `${path} — done: ${ACTIONS} actions, ${totalWaitMs} ms total wait — past ${THRESHOLD_MS} ms each time, attention kept breaking.`;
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
  panelBottom: number;
  panelLeft: number;
  panelW: number;
  monitor: { x: number; y: number; w: number; h: number };
  charX: number;
  charFloor: number;
  charScale: number;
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
  const panelLeft = margin;
  const panelW = w - margin * 2;
  const btnH = Math.max(44, Math.min(48, h * 0.1));
  const btnW = (panelW - 8) / 2;
  const btnRowTop = panelTop + 6;
  const sceneTop = btnRowTop + btnH + 10;
  const sceneH = panelBottom - sceneTop;
  const monitorW = panelW * (w < 560 ? 0.6 : 0.56);
  const monitorX = panelLeft + panelW - monitorW;
  const monitorY = sceneTop;
  const charAreaW = monitorX - panelLeft;
  const charScale = Math.min((charAreaW - 12) / 150, (sceneH - 8) / 240, (h * 0.65) / 240, 1.15);
  const charX = panelLeft + Math.max(0, (charAreaW - 150 * charScale) * (w < 560 ? 0.35 : 0.75)) + 93 * charScale;
  const charFloor = panelBottom - 4 - 6 * charScale;
  const runBtn: HitRect = { id: "run-sprint", x: panelLeft, y: btnRowTop, w: btnW, h: btnH };
  const resetBtn: HitRect = { id: "reset", x: panelLeft + btnW + 8, y: btnRowTop, w: btnW, h: btnH };
  const hits: HitRect[] = [
    { id: "tab-snappy", x: margin, y: tabY, w: tabW, h: tabH },
    { id: "tab-sluggish", x: margin + tabW + tabGap, y: tabY, w: tabW, h: tabH },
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
    panelBottom,
    panelLeft,
    panelW,
    monitor: { x: monitorX, y: monitorY, w: monitorW, h: sceneH },
    charX,
    charFloor,
    charScale,
    runBtn,
    resetBtn,
  };
}

function poseFor(mode: DtMode, phase: DtPhase, inWait: boolean): string {
  if (phase === "idle") return "dev-calm.webp";
  if (phase === "done") return mode === "snappy" ? "dev-confident.webp" : "dev-stalled.webp";
  if (inWait) return mode === "snappy" ? "dev-waiting.webp" : "dev-stalled.webp";
  return mode === "snappy" ? "dev-flow.webp" : "dev-waiting.webp";
}

function drawBackdrop(ctx: CanvasRenderingContext2D, pack: ArtPack, ww: number, hh: number) {
  const bg = assetByFile(pack, "bg-1-desk.webp");
  ctx.fillStyle = "#0f172a";
  ctx.fillRect(0, 0, ww, hh);
  if (bg) {
    const iw = bg.img.width;
    const ih = bg.img.height;
    const scale = Math.max(ww / iw, hh / ih);
    const sw = iw * scale;
    const sh = ih * scale;
    ctx.drawImage(bg.img, (ww - sw) / 2, (hh - sh) / 2, sw, sh);
  }
  ctx.fillStyle = "rgba(15,23,42,0.2)";
  ctx.fillRect(0, 0, ww, hh);
}

function drawMonitorUi(
  ctx: CanvasRenderingContext2D,
  layout: SceneLayout,
  mode: DtMode,
  phase: DtPhase,
  step: number,
  inWait: boolean,
  spinnerAngle: number
) {
  const m = layout.monitor;
  roundRect(ctx, m.x, m.y, m.w, m.h, 10);
  ctx.fillStyle = "rgba(15,23,42,0.92)";
  ctx.fill();
  ctx.strokeStyle = "rgba(148,163,184,0.5)";
  ctx.lineWidth = 2;
  ctx.stroke();
  const compact = m.h < 320;
  const pad = compact ? 10 : 14;
  const gap = compact ? 4 : 6;
  const barY = m.y + pad;
  const meterH = 12;
  const meterY = m.y + m.h - pad - meterH - 2;
  const labelY = meterY - 13;
  const rowsBottom = labelY - 14;
  const chipH = Math.max(1, (rowsBottom - barY - gap * (ACTIONS - 1)) / ACTIONS);
  for (let i = 0; i < ACTIONS; i++) {
    const cy = barY + i * (chipH + gap);
    const done = i < step;
    const active = phase === "running" && i === step && inWait;
    ctx.fillStyle = done ? "#2dd4bf" : "rgba(51,65,85,0.95)";
    if (active) ctx.fillStyle = mode === "snappy" ? "rgba(56,189,248,0.5)" : "rgba(251,146,60,0.55)";
    roundRect(ctx, m.x + 10, cy, m.w - 20, chipH, 6);
    ctx.fill();
    ctx.fillStyle = done ? "#042f2e" : "#f1f5f9";
    ctx.font = `600 ${Math.max(11, Math.min(15, chipH * 0.48))}px system-ui,sans-serif`;
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillText(`Save #${i + 1}`, m.x + 18, cy + chipH / 2);
    if (active) {
      const radius = Math.max(3, Math.min(8, chipH / 2 - 3));
      ctx.save();
      ctx.translate(m.x + m.w - 20 - radius, cy + chipH / 2);
      ctx.rotate(spinnerAngle);
      ctx.strokeStyle = "#fff7ed";
      ctx.lineWidth = 2;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.arc(0, 0, radius, 0, Math.PI * 1.4);
      ctx.stroke();
      ctx.restore();
    } else if (done) {
      ctx.textAlign = "right";
      ctx.fillText("✓", m.x + m.w - 20, cy + chipH / 2);
    }
  }
  const meterX = m.x + 12;
  const meterW = m.w - 24;
  const lat = latencyForMode(mode);
  const fill = Math.min(1, lat / 900);
  const threshX = (THRESHOLD_MS / 900) * meterW;
  ctx.font = `600 ${m.w < 260 ? 10 : 12}px ui-monospace,monospace`;
  ctx.textBaseline = "middle";
  ctx.fillStyle = mode === "snappy" ? "#5eead4" : "#fdba74";
  ctx.textAlign = "left";
  ctx.fillText(`${lat} ms`, meterX, labelY);
  ctx.fillStyle = "#cbd5e1";
  ctx.textAlign = "right";
  ctx.fillText(`Limit ${THRESHOLD_MS} ms`, meterX + meterW, labelY);
  ctx.fillStyle = "#1e293b";
  roundRect(ctx, meterX, meterY, meterW, meterH, 4);
  ctx.fill();
  ctx.fillStyle = lat < THRESHOLD_MS ? "#2dd4bf" : "#fb923c";
  roundRect(ctx, meterX, meterY, meterW * fill, meterH, 4);
  ctx.fill();
  ctx.strokeStyle = "#f8fafc";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(meterX + threshX, meterY - 3);
  ctx.lineTo(meterX + threshX, meterY + meterH + 3);
  ctx.stroke();
}

function drawTabs(ctx: CanvasRenderingContext2D, mode: DtMode, layout: SceneLayout, compact: boolean) {
  const modes: DtMode[] = ["snappy", "sluggish"];
  const labels: Record<DtMode, string[]> = {
    snappy: compact ? ["Under ~400 ms"] : ["Under ~400 ms", "snappy"],
    sluggish: compact ? ["Over ~400 ms"] : ["Over ~400 ms", "sluggish"],
  };
  modes.forEach((m, i) => {
    const x = layout.margin + i * (layout.tabW + 6);
    const active = mode === m;
    ctx.fillStyle = active ? (m === "snappy" ? "rgba(45,212,191,0.88)" : "rgba(251,146,60,0.88)") : "rgba(30,41,59,0.95)";
    roundRect(ctx, x, layout.tabY, layout.tabW, layout.tabH, 8);
    ctx.fill();
    ctx.strokeStyle = active ? "rgba(240,253,250,0.9)" : "rgba(148,163,184,0.55)";
    ctx.lineWidth = active ? 2 : 1.5;
    ctx.stroke();
    ctx.fillStyle = active ? "#0f172a" : "#cbd5e1";
    const fontPx = compact ? 12 : 13;
    ctx.font = `600 ${fontPx}px system-ui,sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    const lines = labels[m];
    const midY = layout.tabY + layout.tabH / 2;
    lines.forEach((line, i) => {
      const offset = (i - (lines.length - 1) / 2) * fontPx * 1.2;
      ctx.fillText(line, x + layout.tabW / 2, midY + offset);
    });
  });
}

function drawBtn(ctx: CanvasRenderingContext2D, rect: HitRect, label: string, accent: string, disabled?: boolean) {
  ctx.fillStyle = disabled ? "rgba(51,65,85,0.9)" : accent;
  roundRect(ctx, rect.x, rect.y, rect.w, rect.h, 8);
  ctx.fill();
  ctx.strokeStyle = disabled ? "rgba(100,116,139,0.5)" : "rgba(240,253,250,0.75)";
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.fillStyle = disabled ? "#94a3b8" : "#f8fafc";
  ctx.font = `600 ${Math.min(14, rect.h * 0.32)}px system-ui,sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(label, rect.x + rect.w / 2, rect.y + rect.h / 2);
}

export default function DohertyThresholdDemo() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const packRef = useRef<ArtPack | null>(null);
  const layoutRef = useRef<SceneLayout | null>(null);
  const hitsRef = useRef<HitRect[]>([]);
  const statusElRef = useRef<HTMLParagraphElement>(null);
  const reduced = useReducedMotion();
  const sim = useRef({
    mode: "snappy" as DtMode,
    phase: "idle" as DtPhase,
    step: 0,
    inWait: false,
    totalWaitMs: 0,
    spinnerAngle: 0,
    runToken: 0,
  });
  const [artReady, setArtReady] = useState(false);
  const [, setTick] = useState(0);
  const bump = () => setTick((t) => t + 1);
  const [controlOverlay, setControlOverlay] = useState<{
    snappy: HitRect;
    sluggish: HitRect;
    run: HitRect;
    reset: HitRect;
  } | null>(null);

  useEffect(() => {
    loadArtPack(SLUG).then((pack) => {
      packRef.current = pack;
      setArtReady(pack.ready);
    });
  }, []);

  const syncStatus = useCallback(() => {
    const s = sim.current;
    const text = deriveDtStatus(s.mode, s.phase, s.step, latencyForMode(s.mode), s.totalWaitMs, s.inWait);
    if (statusElRef.current) statusElRef.current.textContent = text;
  }, []);

  const reset = useCallback(() => {
    sim.current.phase = "idle";
    sim.current.step = 0;
    sim.current.inWait = false;
    sim.current.totalWaitMs = 0;
    sim.current.runToken += 1;
    syncStatus();
    bump();
  }, [syncStatus]);

  const selectMode = useCallback(
    (m: DtMode) => {
      sim.current.mode = m;
      reset();
    },
    [reset]
  );

  const runSprint = useCallback(() => {
    if (sim.current.phase === "running") return;
    const token = ++sim.current.runToken;
    sim.current.phase = "running";
    sim.current.step = 0;
    sim.current.inWait = false;
    sim.current.totalWaitMs = 0;
    const lat = latencyForMode(sim.current.mode);
    const delay = reduced ? 80 : lat;

    const tickAction = (n: number) => {
      if (token !== sim.current.runToken) return;
      sim.current.inWait = true;
      sim.current.step = n;
      syncStatus();
      window.setTimeout(() => {
        if (token !== sim.current.runToken) return;
        sim.current.inWait = false;
        sim.current.totalWaitMs += lat;
        sim.current.step = n + 1;
        syncStatus();
        if (n + 1 >= ACTIONS) {
          sim.current.phase = "done";
          sim.current.inWait = false;
          syncStatus();
          bump();
          return;
        }
        window.setTimeout(() => tickAction(n + 1), reduced ? 40 : 120);
      }, delay);
    };
    tickAction(0);
    syncStatus();
    bump();
  }, [reduced, syncStatus]);

  const paint = useCallback(() => {
    const c = canvasRef.current;
    const pack = packRef.current;
    if (!c || !pack?.ready) return;
    const ctx = c.getContext("2d");
    if (!ctx) return;
    const dpr = getCanvasDpr();
    const ww = c.width / dpr;
    const hh = c.height / dpr;
    const layout = layoutScene(ww, hh);
    layoutRef.current = layout;
    hitsRef.current = layout.hits;
    const s = sim.current;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, ww, hh);
    drawBackdrop(ctx, pack, ww, hh);
    drawTabs(ctx, s.mode, layout, ww < 400);
    drawBtn(ctx, layout.runBtn, "Run sprint", "#0d9488", s.phase === "running");
    drawBtn(ctx, layout.resetBtn, "Reset", "#334155");
    drawMonitorUi(ctx, layout, s.mode, s.phase, s.step, s.inWait, s.spinnerAngle);
    const poseFile = poseFor(s.mode, s.phase, s.inWait);
    const spr = assetByFile(pack, poseFile);
    let stageUnion: SpriteBounds | null = null;
    if (spr) {
      drawSprite(ctx, spr.img, spr.meta, layout.charX, layout.charFloor, layout.charScale);
      stageUnion = spriteBounds(spr.img, spr.meta, layout.charX, layout.charFloor, layout.charScale);
    }
    if (s.phase === "done" && s.mode === "snappy") {
      const bolt = assetByFile(pack, "fx-bolt.webp");
      if (bolt) drawSprite(ctx, bolt.img, bolt.meta, layout.charX + 35 * layout.charScale, layout.charFloor - 200 * layout.charScale, 0.42 * layout.charScale);
    }
    c.dataset.dtDtMode = s.mode;
    c.dataset.dtDtPhase = s.phase;
    c.dataset.dtDtStep = String(s.step);
    c.dataset.dtDtLatency = String(latencyForMode(s.mode));
    c.dataset.dtDtTotalWait = String(s.totalWaitMs);
    c.dataset.dtDtInWait = s.inWait ? "1" : "0";
    c.dataset.dtDtThreshold = String(THRESHOLD_MS);
    c.dataset.dtHits = JSON.stringify(layout.hits);
    reportStageCharacterMetrics(c, stageUnion, ww, hh);
    syncStatus();
    setControlOverlay({
      snappy: layout.hits[0],
      sluggish: layout.hits[1],
      run: layout.runBtn,
      reset: layout.resetBtn,
    });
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
      if (sim.current.inWait) sim.current.spinnerAngle += 0.12;
      paint();
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
    };
  }, [artReady, paint]);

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
      if (id === "tab-snappy") selectMode("snappy");
      if (id === "tab-sluggish") selectMode("sluggish");
      if (id === "run-sprint") runSprint();
      if (id === "reset") reset();
    },
    [hitTest, reset, runSprint, selectMode]
  );

  const hitStyle = (rect: HitRect) =>
    ({
      left: `${rect.x}px`,
      top: `${rect.y}px`,
      width: `${rect.w}px`,
      height: `${rect.h}px`,
    }) as const;

  return (
    <div className="dt-demo-root dt-threshold">
      <p className="dt-status" ref={statusElRef} aria-live="polite" />
      <div className="dt-stage">
        <canvas
          ref={canvasRef}
          className="dt-canvas"
          aria-label="Doherty threshold demo: compare snappy versus sluggish UI response while completing repeated saves"
          onPointerDown={(e) => {
            if (e.button !== 0) return;
            e.preventDefault();
            onPointer(e.clientX, e.clientY);
          }}
          onClick={(e) => onPointer(e.clientX, e.clientY)}
        />
        {controlOverlay ? (
          <div className="dt-controls" role="group" aria-label="Doherty threshold demo controls">
            <button
              type="button"
              className="dt-hit"
              style={hitStyle(controlOverlay.snappy)}
              aria-pressed={sim.current.mode === "snappy"}
              onClick={() => selectMode("snappy")}
            >
              <span className="dt-sr">Under 400 ms snappy</span>
            </button>
            <button
              type="button"
              className="dt-hit"
              style={hitStyle(controlOverlay.sluggish)}
              aria-pressed={sim.current.mode === "sluggish"}
              onClick={() => selectMode("sluggish")}
            >
              <span className="dt-sr">Over 400 ms sluggish</span>
            </button>
            <button
              type="button"
              className="dt-hit"
              style={hitStyle(controlOverlay.run)}
              aria-disabled={sim.current.phase === "running" ? true : undefined}
              onClick={() => runSprint()}
            >
              <span className="dt-sr">Run sprint</span>
            </button>
            <button type="button" className="dt-hit" style={hitStyle(controlOverlay.reset)} onClick={() => reset()}>
              <span className="dt-sr">Reset</span>
            </button>
          </div>
        ) : null}
      </div>
      <style>{demoChromeCss}{`
        .dt-threshold { display: flex; flex-direction: column; gap: 0.5rem; --demo-accent: #2dd4bf; }
        .dt-status { margin: 0; order: -1; font-size: 0.86rem; line-height: 1.45; color: #cbd5e1; min-height: calc(1 * 1.45em); }
        .dt-stage { position: relative; width: 100%; }
        .dt-canvas { display: block; width: 100%; max-width: 100%; height: 440px; min-height: 440px; border-radius: 18px; border: 2px solid rgba(45,212,191,0.42); box-shadow: 0 24px 64px rgba(15,118,110,0.22); background: #060d14; touch-action: manipulation; cursor: pointer; }
        .dt-controls { position: absolute; inset: 0; pointer-events: none; }
        .dt-hit { position: absolute; pointer-events: auto; margin: 0; padding: 0; border: none; background: transparent; cursor: pointer; border-radius: 8px; touch-action: manipulation; }
        .dt-hit:focus-visible { outline: 3px solid #38bdf8; outline-offset: 2px; }
        .dt-hit[aria-disabled="true"] { cursor: default; opacity: 0.72; }
        .dt-sr { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip: rect(0,0,0,0); white-space: nowrap; border: 0; }
        @media (max-width: 559px) {
          .dt-status { font-size: 0.8rem; min-height: calc(2 * 1.45em); }
          .dt-canvas { height: 420px; min-height: 420px; }
        }
        @media (max-width: 389px) {
          /* 320–389px (demo-gate): longest sluggish-done status wraps to 3 lines; 390+ stays 2. */
          .dt-status { min-height: calc(3 * 1.45em); }
        }
      `}</style>
    </div>
  );
}