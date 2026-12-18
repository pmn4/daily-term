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

const SLUG = "goodharts-law";

export type GhMode = "outcomes" | "coverage" | "velocity";

type MetricSnapshot = {
  outcome: number;
  coverage: number;
  velocity: number;
  incidents: number;
};

export const GH_TARGETS: Record<GhMode, MetricSnapshot> = {
  outcomes: { outcome: 84, coverage: 72, velocity: 68, incidents: 12 },
  coverage: { outcome: 39, coverage: 98, velocity: 55, incidents: 34 },
  velocity: { outcome: 36, coverage: 60, velocity: 97, incidents: 51 },
};

type EngineerPose = "idle" | "cheer" | "game" | "worry" | "balanced";

type HitRect = { id: string; x: number; y: number; w: number; h: number };

export function deriveGhStatus(mode: GhMode, m: MetricSnapshot): string {
  const cov = Math.round(m.coverage);
  const vel = Math.round(m.velocity);
  const inc = Math.round(m.incidents);
  if (mode === "outcomes") {
    return `Outcomes lead: ${inc} escapes, ${cov}% coverage still tracks quality — proxy matches goal.`;
  }
  if (mode === "coverage") {
    return `Coverage target: ${cov}% green while ${inc} escapes rise — Goodhart's Law.`;
  }
  return `Velocity is the target: ${vel}% merges, ${inc} incidents climb — proxy divorced from value.`;
}

function poseForMode(mode: GhMode): EngineerPose {
  if (mode === "outcomes") return "balanced";
  if (mode === "coverage") return "game";
  return "worry";
}

function engineerFile(pose: EngineerPose) {
  return `engineer-${pose}.webp`;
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

function drawBackdrop(ctx: CanvasRenderingContext2D, pack: ArtPack, ww: number, hh: number) {
  const bg = assetByFile(pack, "bg-1-office.webp");
  if (!bg) return;
  const scale = Math.max(ww / bg.img.width, hh / bg.img.height) * 1.04;
  const dw = bg.img.width * scale;
  const dh = bg.img.height * scale;
  ctx.drawImage(bg.img, (ww - dw) / 2, hh - dh, dw, dh);
}

type Box = { left: number; top: number; right: number; bottom: number };

function layoutScene(w: number, h: number) {
  const margin = Math.max(8, w * 0.03);
  const tabH = Math.max(44, Math.min(48, h * 0.12));
  const tabsY = margin;
  const tabGap = w < 360 ? 3 : 5;
  const tabW = Math.max(36, (w - margin * 2 - tabGap * 2) / 3);
  const tabsX = margin;
  const chartTop = tabsY + tabH + 8;
  const chartBottom = h - margin - 2;
  const chartH = Math.max(72, chartBottom - chartTop);
  const chartLeft = margin;
  const chartW = w - margin * 2;
  const floorY = Math.min(h - margin - 4, chartBottom - 2);
  /** Left gutter inside the chart panel — engineer stands here, bars use the rest. */
  const engineerGutterW = Math.max(58, Math.min(112, chartW * (w < 400 ? 0.24 : 0.2)));
  const barsGap = 8;
  const barsLeft = chartLeft + engineerGutterW + barsGap;
  const barsW = Math.max(48, chartW - engineerGutterW - barsGap);
  const charX = chartLeft + engineerGutterW * 0.52;
  const compactTabs = w < 400;
  const wideTabs = w >= 560;
  const hits: HitRect[] = [
    { id: "tab-outcomes", x: tabsX, y: tabsY, w: tabW, h: tabH },
    { id: "tab-coverage", x: tabsX + tabW + tabGap, y: tabsY, w: tabW, h: tabH },
    { id: "tab-velocity", x: tabsX + (tabW + tabGap) * 2, y: tabsY, w: tabW, h: tabH },
  ];
  return {
    margin,
    tabH,
    chartTop,
    chartH,
    chartLeft,
    chartW,
    floorY,
    charX,
    engineerGutterW,
    barsLeft,
    barsW,
    tabsY,
    tabW,
    tabsX,
    tabGap,
    compactTabs,
    wideTabs,
    hits,
  };
}

const ESCAPES_BAR_MAX = 70;

function engineerTargetHeightFrac(stageW: number, stageH: number): number {
  const t = Math.min(1, Math.max(0, (stageW - 320) / (1440 - 320)));
  const minFrac = 70 / stageH;
  const maxFrac = 140 / stageH;
  return minFrac + (maxFrac - minFrac) * t;
}

function tabLines(mode: GhMode, compact: boolean): string[] {
  if (mode === "outcomes") return compact ? ["Real", "outcomes"] : ["Real", "outcomes"];
  if (mode === "coverage") return compact ? ["Coverage", "KPI"] : ["Coverage", "KPI"];
  return compact ? ["Velocity", "KPI"] : ["Velocity", "KPI"];
}

function drawTabs(ctx: CanvasRenderingContext2D, mode: GhMode, layout: ReturnType<typeof layoutScene>) {
  const modes: GhMode[] = ["outcomes", "coverage", "velocity"];
  const fontPx = layout.compactTabs ? 8 : layout.wideTabs ? 14 : 11;
  const lineH = fontPx + 2;
  const railW = layout.tabW * 3 + layout.tabGap * 2 + 8;
  ctx.fillStyle = "rgba(2,6,23,0.82)";
  roundRect(ctx, layout.tabsX - 4, layout.tabsY - 3, railW, layout.tabH + 6, 10);
  ctx.fill();
  modes.forEach((m, i) => {
    const x = layout.tabsX + i * (layout.tabW + layout.tabGap);
    const y = layout.tabsY;
    const active = mode === m;
    ctx.fillStyle = active ? "rgba(225,29,72,0.78)" : "rgba(30,41,59,0.96)";
    roundRect(ctx, x, y, layout.tabW, layout.tabH, 8);
    ctx.fill();
    ctx.strokeStyle = active ? "rgba(255,228,230,0.95)" : "rgba(148,163,184,0.65)";
    ctx.lineWidth = active ? 2 : 1.5;
    ctx.stroke();
    ctx.fillStyle = active ? "#ffe4e6" : "#cbd5e1";
    ctx.font = `600 ${fontPx}px system-ui,sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    const lines = tabLines(m, layout.compactTabs);
    const blockH = lines.length * lineH;
    const startY = y + layout.tabH / 2 - blockH / 2 + lineH / 2;
    lines.forEach((line, li) => {
      ctx.fillText(line, x + layout.tabW / 2, startY + li * lineH);
    });
  });
}

type BarGeom = { id: string; bar: Box; value: Box; label: Box };

function drawBar(
  ctx: CanvasRenderingContext2D,
  x: number,
  baseline: number,
  w: number,
  pct: number,
  maxH: number,
  color: string,
  label: string,
  danger: boolean,
  id: string,
  valueText?: string
): BarGeom {
  const h = (pct / 100) * maxH;
  roundRect(ctx, x, baseline - h, w, h, 5);
  ctx.fillStyle = color;
  ctx.fill();
  ctx.strokeStyle = danger ? "rgba(251,113,133,0.55)" : "rgba(248,250,252,0.2)";
  ctx.lineWidth = danger ? 2 : 1;
  ctx.stroke();
  const display = valueText ?? `${Math.round(pct)}%`;
  ctx.fillStyle = "#e2e8f0";
  ctx.font = "600 9px ui-monospace,monospace";
  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";
  const valueY = baseline - h - 5;
  ctx.fillText(display, x + w / 2, valueY);
  ctx.font = "600 10px system-ui,sans-serif";
  ctx.fillStyle = "#94a3b8";
  const labelY = baseline + 13;
  ctx.fillText(label, x + w / 2, labelY);
  const pad = 2;
  return {
    id,
    bar: { left: x - pad, top: baseline - h - pad, right: x + w + pad, bottom: baseline + pad },
    value: { left: x - pad, top: valueY - 11, right: x + w + pad, bottom: valueY + 2 },
    label: { left: x - pad, top: labelY - 11, right: x + w + pad, bottom: labelY + 3 },
  };
}

function boxesOverlap(a: Box, b: Box): boolean {
  return !(a.right < b.left || a.left > b.right || a.bottom < b.top || a.top > b.bottom);
}

function drawChart(
  ctx: CanvasRenderingContext2D,
  layout: ReturnType<typeof layoutScene>,
  m: MetricSnapshot,
  mode: GhMode,
  ww: number
): { barBoxes: Box[]; subtitleBox: Box | null } {
  const pad = 6;
  const panelX = layout.chartLeft - pad;
  const panelY = layout.chartTop - pad;
  const panelW = layout.chartW + pad * 2;
  const panelH = layout.chartH + pad * 2;
  roundRect(ctx, panelX, panelY, panelW, panelH, 12);
  ctx.fillStyle = "rgba(2,8,23,0.72)";
  ctx.fill();
  ctx.strokeStyle = "rgba(148,163,184,0.35)";
  ctx.stroke();

  const subtitleStrip = ww >= 360 ? 20 : 0;
  const baseline = layout.chartTop + layout.chartH - 22;
  const maxH = Math.max(36, layout.chartH - 40 - subtitleStrip);
  const gap = Math.max(3, layout.barsW * 0.03);
  const barW = Math.max(8, (layout.barsW - gap * 3) / 4);
  let x = layout.barsLeft;
  const outcomeDanger = m.outcome < 45;
  const covDanger = mode === "coverage" && m.coverage > 92 && m.outcome < 50;
  const velDanger = mode === "velocity" && m.velocity > 90 && m.incidents > 40;
  const incBarPct = Math.min(100, (m.incidents / ESCAPES_BAR_MAX) * 100);
  const incCount = String(Math.round(m.incidents));
  const geoms: BarGeom[] = [];
  geoms.push(
    drawBar(
      ctx,
      x,
      baseline,
      barW,
      m.outcome,
      maxH,
      outcomeDanger ? "#fb7185" : "#34d399",
      "Outcome",
      outcomeDanger,
      "outcome"
    )
  );
  x += barW + gap;
  geoms.push(
    drawBar(
      ctx,
      x,
      baseline,
      barW,
      m.coverage,
      maxH,
      covDanger ? "#fbbf24" : "#38bdf8",
      "Coverage",
      covDanger,
      "coverage"
    )
  );
  x += barW + gap;
  geoms.push(
    drawBar(
      ctx,
      x,
      baseline,
      barW,
      m.velocity,
      maxH,
      velDanger ? "#fbbf24" : "#a78bfa",
      "Velocity",
      velDanger,
      "velocity"
    )
  );
  x += barW + gap;
  geoms.push(
    drawBar(
      ctx,
      x,
      baseline,
      barW,
      incBarPct,
      maxH,
      incBarPct > 40 ? "#fb7185" : "#64748b",
      "Escapes",
      incBarPct > 40,
      "escapes",
      incCount
    )
  );

  const gutterX = layout.chartLeft;
  ctx.strokeStyle = "rgba(100,116,139,0.28)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(gutterX + layout.engineerGutterW + 2, panelY + 8);
  ctx.lineTo(gutterX + layout.engineerGutterW + 2, panelY + panelH - 8);
  ctx.stroke();

  let subtitleBox: Box | null = null;
  if (ww >= 360) {
    ctx.fillStyle = "#64748b";
    ctx.font = "600 9px ui-monospace,monospace";
    ctx.textAlign = "left";
    const subY = panelY + 11;
    ctx.fillText("ESCAPED = proxy defects / quarter", layout.barsLeft, subY);
    subtitleBox = { left: layout.barsLeft, top: panelY + 2, right: panelX + panelW - 8, bottom: panelY + 18 };
  }

  const barBoxes = geoms.flatMap((g) => [g.bar, g.value, g.label]);
  return { barBoxes, subtitleBox };
}

export default function GoodhartsLawDemo() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const statusElRef = useRef<HTMLParagraphElement>(null);
  const reduced = useReducedMotion() ?? false;
  const [mode, setMode] = useState<GhMode>("outcomes");
  const [artReady, setArtReady] = useState(false);
  const packRef = useRef<ArtPack | null>(null);
  const modeRef = useRef(mode);
  const metricsRef = useRef<MetricSnapshot>({ ...GH_TARGETS.outcomes });
  const targetRef = useRef<MetricSnapshot>({ ...GH_TARGETS.outcomes });
  const hitsRef = useRef<HitRect[]>([]);
  const [tabOverlay, setTabOverlay] = useState<{
    outcomes: HitRect;
    coverage: HitRect;
    velocity: HitRect;
  } | null>(null);

  const syncTabOverlay = useCallback((w: number, h: number) => {
    if (w < 2) return;
    const layout = layoutScene(w, h);
    setTabOverlay({
      outcomes: layout.hits[0]!,
      coverage: layout.hits[1]!,
      velocity: layout.hits[2]!,
    });
  }, []);
  const outcomesTabRef = useRef<HTMLButtonElement>(null);
  const coverageTabRef = useRef<HTMLButtonElement>(null);
  const velocityTabRef = useRef<HTMLButtonElement>(null);
  modeRef.current = mode;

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

  const selectMode = useCallback((next: GhMode) => {
    modeRef.current = next;
    setMode(next);
    const target = { ...GH_TARGETS[next] };
    targetRef.current = target;
    metricsRef.current = { ...target };
  }, []);

  const paint = useCallback(() => {
    const c = canvasRef.current;
    const pack = packRef.current;
    if (!c) return;
    const ctx = c.getContext("2d");
    if (!ctx) return;
    const dpr = getCanvasDpr();
    const ww = c.clientWidth;
    const hh = c.clientHeight;
    if (ww < 2) return;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, c.width, c.height);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    if (!pack?.ready) {
      drawArtSkeleton(ctx, ww, hh, "#fb7185");
      reportStageCharacterMetrics(c, null, ww, hh);
      return;
    }

    const layout = layoutScene(ww, hh);
    hitsRef.current = layout.hits;

    drawBackdrop(ctx, pack, ww, hh);
    drawTabs(ctx, modeRef.current, layout);
    const { barBoxes, subtitleBox } = drawChart(ctx, layout, metricsRef.current, modeRef.current, ww);

    const pose = poseForMode(modeRef.current);
    const eng = assetByFile(pack, engineerFile(pose));
    const targetFrac = engineerTargetHeightFrac(ww, hh);
    const minScale = eng ? (hh * 0.26) / eng.img.height : 0.32;
    let scale = eng ? (hh * targetFrac) / eng.img.height : 0.4;
    let charBounds: SpriteBounds | null = null;
    if (eng) {
      const gutterLeft = layout.chartLeft + 2;
      const gutterRight = layout.chartLeft + layout.engineerGutterW - 4;
      for (let i = 0; i < 16; i++) {
        const b = spriteBounds(eng.img, eng.meta, layout.charX, layout.floorY, scale);
        if (
          b.left >= gutterLeft &&
          b.right <= gutterRight &&
          b.bottom <= layout.floorY + 2 &&
          b.top >= layout.chartTop + 4
        ) {
          break;
        }
        scale = Math.max(minScale, scale * 0.92);
      }
      scale = Math.max(minScale, scale);
      drawSprite(ctx, eng.img, eng.meta, layout.charX, layout.floorY, scale);
      charBounds = spriteBounds(eng.img, eng.meta, layout.charX, layout.floorY, scale);
    }
    reportStageCharacterMetrics(c, charBounds, ww, hh);

    const charBox: Box | null = charBounds
      ? { left: charBounds.left, top: charBounds.top, right: charBounds.right, bottom: charBounds.bottom }
      : null;
    if (charBox) {
      c.dataset.dtGhCharBox = JSON.stringify(charBox);
      const layoutBoxes = subtitleBox ? [...barBoxes, subtitleBox] : barBoxes;
      c.dataset.dtGhBarBoxes = JSON.stringify(layoutBoxes);
      const overlap = layoutBoxes.some((b) => boxesOverlap(charBox, b));
      c.dataset.dtGhLayoutOk = overlap ? "0" : "1";
    } else {
      delete c.dataset.dtGhCharBox;
      delete c.dataset.dtGhBarBoxes;
      delete c.dataset.dtGhLayoutOk;
    }

    const m = metricsRef.current;
    const statusNow = deriveGhStatus(modeRef.current, m);
    if (statusElRef.current) statusElRef.current.textContent = statusNow;

    const cov = Math.round(m.coverage);
    const out = Math.round(m.outcome);
    const vel = Math.round(m.velocity);
    const inc = Math.round(m.incidents);
    const paradox =
      modeRef.current !== "outcomes" &&
      ((modeRef.current === "coverage" && cov >= 95 && out <= 42) ||
        (modeRef.current === "velocity" && vel >= 95 && inc >= 48));

    c.dataset.dtGhMode = modeRef.current;
    c.dataset.dtGhOutcome = String(out);
    c.dataset.dtGhCoverage = String(cov);
    c.dataset.dtGhVelocity = String(vel);
    c.dataset.dtGhIncidents = String(inc);
    c.dataset.dtGhGoodhart = paradox ? "1" : "0";
    c.dataset.dtGhPose = pose;
    c.dataset.dtGhStatus = statusNow;
    c.dataset.dtHits = JSON.stringify(layout.hits);
  }, [artReady, mode]);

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
      syncTabOverlay(r.width, r.height);
      paint();
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(c);

    let raf = 0;
    const tick = () => {
      paint();
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
    };
  }, [paint, syncTabOverlay]);

  const onTabKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLButtonElement>, which: GhMode) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        selectMode(which);
        return;
      }
      const order: GhMode[] = ["outcomes", "coverage", "velocity"];
      const idx = order.indexOf(which);
      if (e.key === "ArrowRight" && idx < order.length - 1) {
        e.preventDefault();
        const next = order[idx + 1]!;
        if (next === "coverage") coverageTabRef.current?.focus();
        if (next === "velocity") velocityTabRef.current?.focus();
        selectMode(next);
      }
      if (e.key === "ArrowLeft" && idx > 0) {
        e.preventDefault();
        const prev = order[idx - 1]!;
        if (prev === "outcomes") outcomesTabRef.current?.focus();
        if (prev === "coverage") coverageTabRef.current?.focus();
        selectMode(prev);
      }
    },
    [selectMode]
  );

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
      if (id === "tab-outcomes") selectMode("outcomes");
      if (id === "tab-coverage") selectMode("coverage");
      if (id === "tab-velocity") selectMode("velocity");
    },
    [hitTest, selectMode]
  );

  const tabBtnStyle = (rect: HitRect) =>
    ({
      left: `${rect.x}px`,
      top: `${rect.y}px`,
      width: `${rect.w}px`,
      height: `${rect.h}px`,
    }) as const;

  return (
    <div className="dt-demo-root gh">
      <p className="gh-status" ref={statusElRef} aria-live="polite" />
      <div className="gh-stage">
        <canvas
          ref={canvasRef}
          className="gh-canvas"
          aria-label="Goodhart's Law metrics dashboard"
          onPointerDown={(e) => {
            e.preventDefault();
            onPointer(e.clientX, e.clientY);
          }}
          onClick={(e) => onPointer(e.clientX, e.clientY)}
        />
        {tabOverlay ? (
          <div className="gh-tablist" role="tablist" aria-label="Optimization target">
            <button
              type="button"
              id="gh-tab-outcomes"
              ref={outcomesTabRef}
              role="tab"
              className="gh-tab"
              style={tabBtnStyle(tabOverlay.outcomes)}
              aria-selected={mode === "outcomes"}
              tabIndex={mode === "outcomes" ? 0 : -1}
              onClick={() => selectMode("outcomes")}
              onKeyDown={(e) => onTabKeyDown(e, "outcomes")}
            >
              <span className="gh-tab__label">Real outcomes</span>
            </button>
            <button
              type="button"
              id="gh-tab-coverage"
              ref={coverageTabRef}
              role="tab"
              className="gh-tab"
              style={tabBtnStyle(tabOverlay.coverage)}
              aria-selected={mode === "coverage"}
              tabIndex={mode === "coverage" ? 0 : -1}
              onClick={() => selectMode("coverage")}
              onKeyDown={(e) => onTabKeyDown(e, "coverage")}
            >
              <span className="gh-tab__label">Coverage KPI</span>
            </button>
            <button
              type="button"
              id="gh-tab-velocity"
              ref={velocityTabRef}
              role="tab"
              className="gh-tab"
              style={tabBtnStyle(tabOverlay.velocity)}
              aria-selected={mode === "velocity"}
              tabIndex={mode === "velocity" ? 0 : -1}
              onClick={() => selectMode("velocity")}
              onKeyDown={(e) => onTabKeyDown(e, "velocity")}
            >
              <span className="gh-tab__label">Velocity KPI</span>
            </button>
          </div>
        ) : null}
      </div>
      <p className="gh-hint">Switch what leadership rewards — watch the proxy detach from outcomes.</p>
      <style>{demoChromeCss}{`
        .gh { display: flex; flex-direction: column; gap: 0.45rem; --demo-accent: #fb7185; }
        .gh-status { margin: 0; font-size: 0.86rem; line-height: 1.45; color: #cbd5e1; min-height: calc(2 * 1.45em); max-height: calc(2 * 1.45em); overflow: hidden; }
        .gh-hint { margin: 0; font-size: 0.78rem; color: #64748b; }
        .gh-stage { position: relative; width: 100%; }
        .gh-canvas {
          display: block; width: 100%; max-width: 100%;
          height: 255px; min-height: 255px; max-height: 255px;
          border-radius: 18px; border: 2px solid rgba(251,113,133,0.42);
          box-shadow: 0 20px 56px rgba(190,24,93,0.2); background: #071018;
          touch-action: manipulation; cursor: pointer;
        }
        .gh-tablist { position: absolute; inset: 0; pointer-events: none; }
        .gh-tab {
          position: absolute; pointer-events: auto; margin: 0; padding: 0;
          border: none; background: transparent; cursor: pointer; border-radius: 8px;
          touch-action: manipulation;
        }
        .gh-tab__label {
          position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px;
          overflow: hidden; clip: rect(0,0,0,0); white-space: nowrap; border: 0;
        }
        .gh-tab:focus-visible {
          outline: 3px solid #38bdf8; outline-offset: 2px;
          box-shadow: 0 0 0 5px rgba(56,189,248,0.45);
        }
        @media (max-width: 559px) {
          .gh-status { font-size: 0.8rem; }
        }
      `}</style>
    </div>
  );
}