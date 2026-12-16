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

const SLUG = "simpsons-paradox";

/** Charig et al. kidney-stone cohort (rounded): A wins each severity, B wins pooled. */
export const COHORT = {
  small: { aSuccess: 81, aN: 87, bSuccess: 234, bN: 270 },
  large: { aSuccess: 192, aN: 270, bSuccess: 55, bN: 80 },
} as const;

export type SpView = "overall" | "split";

export function rate(success: number, n: number): number {
  return success / n;
}

export function overallRates() {
  const { small, large } = COHORT;
  const aN = small.aN + large.aN;
  const bN = small.bN + large.bN;
  const aSuccess = small.aSuccess + large.aSuccess;
  const bSuccess = small.bSuccess + large.bSuccess;
  return {
    a: rate(aSuccess, aN),
    b: rate(bSuccess, bN),
    aPct: Math.round(rate(aSuccess, aN) * 1000) / 10,
    bPct: Math.round(rate(bSuccess, bN) * 1000) / 10,
  };
}

function segmentWinner(which: "small" | "large"): "A" | "B" {
  const s = COHORT[which];
  const ra = rate(s.aSuccess, s.aN);
  const rb = rate(s.bSuccess, s.bN);
  return ra >= rb ? "A" : "B";
}

export function paradoxActive(view: SpView): boolean {
  if (view !== "split") return false;
  const ov = overallRates();
  const overallB = ov.b > ov.a;
  return overallB && segmentWinner("small") === "A" && segmentWinner("large") === "A";
}

/** Status line is always derived from the same numbers painted on the chart. */
export function deriveSimpsonsStatus(view: SpView): string {
  const ov = overallRates();
  const smA = Math.round(rate(COHORT.small.aSuccess, COHORT.small.aN) * 1000) / 10;
  const smB = Math.round(rate(COHORT.small.bSuccess, COHORT.small.bN) * 1000) / 10;
  const lgA = Math.round(rate(COHORT.large.aSuccess, COHORT.large.aN) * 1000) / 10;
  const lgB = Math.round(rate(COHORT.large.bSuccess, COHORT.large.bN) * 1000) / 10;
  if (view === "overall") {
    const leader = ov.b > ov.a ? "B" : "A";
    return `Overall: Treatment ${leader} leads (${ov.bPct}% vs ${ov.aPct}%). Slice by severity to see the flip.`;
  }
  if (paradoxActive(view)) {
    return `Split: A wins small (${smA}% vs ${smB}%) and large (${lgA}% vs ${lgB}%), yet B wins overall (${ov.bPct}% vs ${ov.aPct}%) — Simpson's paradox.`;
  }
  return `Split by severity: compare success rates inside each group.`;
}

type HitRect = { id: string; x: number; y: number; w: number; h: number };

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

function layoutScene(w: number, h: number) {
  const margin = Math.max(8, w * 0.03);
  const tabH = Math.max(44, Math.min(48, h * 0.12));
  const chartTop = margin + tabH + 8;
  const chartBottom = h - margin - 6;
  const chartH = Math.max(80, chartBottom - chartTop);
  const charZoneW = w < 420 ? w * 0.34 : w * 0.3;
  const chartLeft = margin + charZoneW + 6;
  const chartRight = w - margin;
  const chartW = Math.max(60, chartRight - chartLeft);
  const floorY = h * 0.88;
  const charX = margin + charZoneW * 0.52;
  const tabsY = margin;
  const tabGap = w < 360 ? 4 : 6;
  const tabW = Math.min(w >= 900 ? 152 : 118, Math.max(52, (chartW - tabGap) / 2));
  const tabsX = chartLeft;
  const compactTabs = w < 400;
  const hits: HitRect[] = [
    { id: "tab-overall", x: tabsX, y: tabsY, w: tabW, h: tabH },
    { id: "tab-split", x: tabsX + tabW + tabGap, y: tabsY, w: tabW, h: tabH },
  ];
  return {
    margin,
    tabH,
    chartTop,
    chartH,
    chartLeft,
    chartW,
    charZoneW,
    floorY,
    charX,
    tabsY,
    tabW,
    tabsX,
    tabGap,
    compactTabs,
    hits,
    stageW: w,
  };
}

function drawTabs(
  ctx: CanvasRenderingContext2D,
  view: SpView,
  layout: ReturnType<typeof layoutScene>
) {
  const labels: { id: SpView; lines: string[] }[] = [
    { id: "overall", lines: ["Overall"] },
    {
      id: "split",
      lines: layout.compactTabs ? ["Split", "by severity"] : ["Split by", "severity"],
    },
  ];
  const fontPx = layout.compactTabs ? 9 : layout.tabW < 72 ? 9 : 10;
  const lineH = fontPx + 2;
  const railW = layout.tabW * 2 + layout.tabGap + 8;
  ctx.fillStyle = "rgba(2,6,23,0.78)";
  roundRect(ctx, layout.tabsX - 4, layout.tabsY - 3, railW, layout.tabH + 6, 10);
  ctx.fill();
  labels.forEach((lab, i) => {
    const x = layout.tabsX + i * (layout.tabW + layout.tabGap);
    const y = layout.tabsY;
    const active = view === lab.id;
    ctx.fillStyle = active ? "rgba(45,212,191,0.38)" : "rgba(51,65,85,0.94)";
    roundRect(ctx, x, y, layout.tabW, layout.tabH, 8);
    ctx.fill();
    ctx.strokeStyle = active ? "rgba(45,212,191,0.85)" : "rgba(148,163,184,0.45)";
    ctx.lineWidth = active ? 2 : 1;
    ctx.stroke();
    ctx.fillStyle = active ? "#ccfbf1" : "#cbd5e1";
    ctx.font = `600 ${fontPx}px system-ui,sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    const blockH = lab.lines.length * lineH;
    const startY = y + layout.tabH / 2 - blockH / 2 + lineH / 2;
    lab.lines.forEach((line, li) => {
      ctx.fillText(line, x + layout.tabW / 2, startY + li * lineH);
    });
  });
}

function drawBar(
  ctx: CanvasRenderingContext2D,
  x: number,
  baseline: number,
  w: number,
  h: number,
  color: string,
  label: string,
  pct: number
) {
  roundRect(ctx, x, baseline - h, w, h, 4);
  ctx.fillStyle = color;
  ctx.fill();
  ctx.strokeStyle = "rgba(248,250,252,0.25)";
  ctx.stroke();
  ctx.fillStyle = "#e2e8f0";
  ctx.font = "600 10px ui-monospace,monospace";
  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";
  ctx.fillText(`${pct}%`, x + w / 2, baseline - h - 6);
  ctx.font = "600 11px system-ui,sans-serif";
  ctx.fillText(label, x + w / 2, baseline + 14);
}

/** Light % on a dark pill above the bar — never inside the narrow bar fill. */
function drawPctPill(
  ctx: CanvasRenderingContext2D,
  cx: number,
  topY: number,
  pctStr: string,
  fontPx: number,
  minY: number
) {
  let size = fontPx;
  ctx.font = `600 ${size}px ui-monospace,monospace`;
  let tw = ctx.measureText(pctStr).width;
  while (size > 6 && tw > 44) {
    size -= 1;
    ctx.font = `600 ${size}px ui-monospace,monospace`;
    tw = ctx.measureText(pctStr).width;
  }
  const padX = 4;
  const padY = 2;
  const pillW = tw + padX * 2;
  const pillH = size + padY * 2;
  let py = topY - pillH - 2;
  if (py < minY) py = minY;
  const px = cx - pillW / 2;
  ctx.fillStyle = "rgba(6,10,24,0.94)";
  roundRect(ctx, px, py, pillW, pillH, 4);
  ctx.fill();
  ctx.strokeStyle = "rgba(148,163,184,0.45)";
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.fillStyle = "#f8fafc";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(pctStr, cx, py + pillH / 2);
}

/** Split columns use narrower bars — pill labels above, staggered A vs B. */
function drawSplitBar(
  ctx: CanvasRenderingContext2D,
  x: number,
  baseline: number,
  w: number,
  h: number,
  color: string,
  label: string,
  pct: number,
  pctFontPx: number,
  staggerY: number,
  panelTop: number
) {
  roundRect(ctx, x, baseline - h, w, h, 3);
  ctx.fillStyle = color;
  ctx.fill();
  ctx.strokeStyle = "rgba(248,250,252,0.22)";
  ctx.stroke();
  const pctStr = `${pct}%`;
  const barTop = baseline - h;
  drawPctPill(ctx, x + w / 2, barTop - staggerY, pctStr, pctFontPx, panelTop + 20);
  ctx.fillStyle = "#cbd5e1";
  ctx.font = `600 ${Math.max(8, pctFontPx)}px system-ui,sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";
  ctx.fillText(label, x + w / 2, baseline + 12);
}

function drawOverallChart(
  ctx: CanvasRenderingContext2D,
  layout: ReturnType<typeof layoutScene>,
  anim: number
) {
  const ov = overallRates();
  const panelX = layout.chartLeft;
  const panelY = layout.chartTop;
  const panelW = layout.chartW;
  const panelH = layout.chartH;
  ctx.fillStyle = "rgba(8,15,30,0.55)";
  roundRect(ctx, panelX, panelY, panelW, panelH, 10);
  ctx.fill();
  ctx.strokeStyle = "rgba(45,212,191,0.35)";
  ctx.stroke();

  const barAreaH = panelH - 44;
  const baseline = panelY + panelH - 22;
  const barW = Math.min(52, panelW * 0.22);
  const gap = panelW * 0.12;
  const cx = panelX + panelW / 2;
  const aX = cx - gap / 2 - barW;
  const bX = cx + gap / 2;
  const aH = barAreaH * ov.a * anim;
  const bH = barAreaH * ov.b * anim;
  drawBar(ctx, aX, baseline, barW, aH, "rgba(251,146,60,0.88)", "A", ov.aPct);
  drawBar(ctx, bX, baseline, barW, bH, "rgba(45,212,191,0.9)", "B", ov.bPct);

  ctx.fillStyle = "#94a3b8";
  ctx.font = "600 11px system-ui,sans-serif";
  ctx.textAlign = "center";
  ctx.fillText("Pooled success rate", panelX + panelW / 2, panelY + 16);
}

function drawSplitChart(
  ctx: CanvasRenderingContext2D,
  layout: ReturnType<typeof layoutScene>,
  anim: number
): { panelX: number; panelY: number; panelW: number; panelH: number } {
  const panelX = layout.chartLeft;
  const panelY = layout.chartTop;
  const panelW = layout.chartW;
  const panelH = layout.chartH;
  ctx.fillStyle = "rgba(8,15,30,0.55)";
  roundRect(ctx, panelX, panelY, panelW, panelH, 10);
  ctx.fill();
  ctx.strokeStyle = "rgba(251,146,60,0.35)";
  ctx.stroke();

  const groups = [
    { title: "Small cases", key: "small" as const },
    { title: "Large cases", key: "large" as const },
  ];
  const colW = panelW / 2;
  groups.forEach((g, gi) => {
    const c = COHORT[g.key];
    const ra = rate(c.aSuccess, c.aN);
    const rb = rate(c.bSuccess, c.bN);
    const aPct = Math.round(ra * 1000) / 10;
    const bPct = Math.round(rb * 1000) / 10;
    const gx = panelX + gi * colW + colW / 2;
    ctx.fillStyle = "#94a3b8";
    ctx.font = "600 10px system-ui,sans-serif";
    ctx.textAlign = "center";
    ctx.fillText(g.title, gx, panelY + 14);

    const barAreaH = panelH - 58;
    const baseline = panelY + panelH - 18;
    const barGap = layout.stageW < 400 ? 5 : 7;
    const barW = Math.max(18, Math.min(layout.stageW < 500 ? 20 : 26, colW * 0.22));
    const aX = gx - barGap / 2 - barW;
    const bX = gx + barGap / 2;
    const pctFont = layout.stageW < 400 ? 8 : 9;
    drawSplitBar(
      ctx,
      aX,
      baseline,
      barW,
      barAreaH * ra * anim,
      "rgba(251,146,60,0.88)",
      "A",
      aPct,
      pctFont,
      10,
      panelY
    );
    drawSplitBar(
      ctx,
      bX,
      baseline,
      barW,
      barAreaH * rb * anim,
      "rgba(45,212,191,0.9)",
      "B",
      bPct,
      pctFont,
      0,
      panelY
    );
  });
  return { panelX, panelY, panelW, panelH };
}

function poseFor(view: SpView): string {
  if (view === "overall") return "point";
  if (paradoxActive(view)) return "aha";
  if (view === "split") return "paradox";
  return "idle";
}

type TabOverlay = {
  overall: { x: number; y: number; w: number; h: number };
  split: { x: number; y: number; w: number; h: number };
};

export default function SimpsonsParadoxDemo() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const overallTabRef = useRef<HTMLButtonElement>(null);
  const splitTabRef = useRef<HTMLButtonElement>(null);
  const statusElRef = useRef<HTMLParagraphElement>(null);
  const packRef = useRef<ArtPack | null>(null);
  const viewRef = useRef<SpView>("overall");
  const animRef = useRef(1);
  const hitsRef = useRef<HitRect[]>([]);
  const [view, setView] = useState<SpView>("overall");
  const [tabOverlay, setTabOverlay] = useState<TabOverlay | null>(null);
  const [artReady, setArtReady] = useState(false);
  const reduced = useReducedMotion() ?? false;

  const syncTabOverlay = useCallback((w: number, h: number) => {
    if (w < 2) return;
    const layout = layoutScene(w, h);
    setTabOverlay({
      overall: { x: layout.tabsX, y: layout.tabsY, w: layout.tabW, h: layout.tabH },
      split: {
        x: layout.tabsX + layout.tabW + layout.tabGap,
        y: layout.tabsY,
        w: layout.tabW,
        h: layout.tabH,
      },
    });
  }, []);

  useEffect(() => {
    viewRef.current = view;
    animRef.current = 0;
  }, [view]);

  useEffect(() => {
    let cancelled = false;
    loadArtPack(SLUG)
      .then((pack) => {
        if (!cancelled) {
          packRef.current = pack;
          setArtReady(pack.ready);
        }
      })
      .catch(() => setArtReady(false));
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
    const dpr = getCanvasDpr();
    const w = c.clientWidth;
    const h = c.clientHeight;
    if (w < 2) return;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, c.width, c.height);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const layout = layoutScene(w, h);
    hitsRef.current = layout.hits;

    if (!pack?.ready) {
      drawArtSkeleton(ctx, w, h, "#2dd4bf");
      reportStageCharacterMetrics(c, null, w, h);
      return;
    }

    const bg = assetByFile(pack, "bg-1-office.webp");
    if (bg) {
      const scale = Math.max(w / bg.img.width, h / bg.img.height) * 1.03;
      const dw = bg.img.width * scale;
      const dh = bg.img.height * scale;
      ctx.drawImage(bg.img, (w - dw) / 2, h - dh, dw, dh);
    }

    const anim = reduced ? 1 : Math.min(1, animRef.current);
    drawTabs(ctx, view, layout);
    let splitPanel: ReturnType<typeof drawSplitChart> | null = null;
    if (view === "overall") drawOverallChart(ctx, layout, anim);
    else splitPanel = drawSplitChart(ctx, layout, anim);

    const pose = poseFor(view);
    const spr =
      assetByFile(pack, `analyst-${pose}.webp`) ?? assetByFile(pack, "analyst-idle.webp");
    let charBounds: SpriteBounds | null = null;
    if (spr) {
      // natural* is reliable before the image is attached to the DOM (width/height can stay 0).
      const iw = spr.img.naturalWidth || spr.img.width || 1;
      const ih = spr.img.naturalHeight || spr.img.height || 1;
      const scale = Math.min((h * 0.55) / ih, (layout.charZoneW * 1.1) / iw);
      drawSprite(ctx, spr.img, spr.meta, layout.charX, layout.floorY, scale);
      charBounds = spriteBounds(spr.img, spr.meta, layout.charX, layout.floorY, scale);
    }

    if (view === "split" && paradoxActive(view) && splitPanel) {
      const warn = assetByFile(pack, "fx-warn.webp");
      if (warn) {
        const pulse = 0.88 + 0.12 * Math.sin(Date.now() / 420);
        const fxW = warn.img.naturalWidth || warn.img.width || 1;
        const ws =
          ((layout.stageW < 400 ? layout.chartW * 0.1 : layout.chartW * 0.12) / fxW) * pulse;
        const inset = Math.max(10, layout.margin);
        const warnX = splitPanel.panelX + inset;
        const warnY = splitPanel.panelY + splitPanel.panelH - inset;
        drawSprite(ctx, warn.img, warn.meta, warnX, warnY, ws);
      }
    }

    reportStageCharacterMetrics(c, charBounds, w, h);

    const statusNow = deriveSimpsonsStatus(view);
    if (statusElRef.current) statusElRef.current.textContent = statusNow;

    const ov = overallRates();
    c.dataset.dtSpView = view;
    c.dataset.dtSpOverallWinner = ov.b > ov.a ? "B" : "A";
    c.dataset.dtSpSmallWinner = segmentWinner("small");
    c.dataset.dtSpLargeWinner = segmentWinner("large");
    c.dataset.dtSpParadox = paradoxActive(view) ? "1" : "0";
    c.dataset.dtSpStatus = statusNow;
    c.dataset.dtHits = JSON.stringify(
      layout.hits.map((r) => ({
        id: r.id,
        x: Math.round(r.x),
        y: Math.round(r.y),
        w: Math.round(r.w),
        h: Math.round(r.h),
      }))
    );
  }, [artReady, reduced, view]);

  useEffect(() => {
    const c = canvasRef.current;
    if (!c) return;
    const resize = () => {
      const r = c.getBoundingClientRect();
      if (r.width < 2) return;
      const dpr = getCanvasDpr();
      c.width = Math.round(r.width * dpr);
      c.height = Math.round(r.height * dpr);
      syncTabOverlay(r.width, r.height);
      paint();
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(c);

    let raf = 0;
    const tick = (t: number) => {
      if (!reduced && animRef.current < 1) {
        animRef.current = Math.min(1, animRef.current + 0.045);
      }
      paint();
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
    };
  }, [paint, reduced, syncTabOverlay]);

  const selectView = useCallback((next: SpView) => {
    setView(next);
  }, []);

  const onTabKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLButtonElement>, which: SpView) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        selectView(which);
        return;
      }
      if (e.key === "ArrowRight" && which === "overall") {
        e.preventDefault();
        splitTabRef.current?.focus();
        selectView("split");
      }
      if (e.key === "ArrowLeft" && which === "split") {
        e.preventDefault();
        overallTabRef.current?.focus();
        selectView("overall");
      }
    },
    [selectView]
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
      if (id === "tab-overall") selectView("overall");
      if (id === "tab-split") selectView("split");
    },
    [hitTest, selectView]
  );

  const tabBtnStyle = (rect: { x: number; y: number; w: number; h: number }) =>
    ({
      left: `${rect.x}px`,
      top: `${rect.y}px`,
      width: `${rect.w}px`,
      height: `${rect.h}px`,
    }) as const;

  return (
    <div className="dt-demo-root sp">
      <p className="sp-status" ref={statusElRef} aria-live="polite" />
      <div className="sp-stage">
        <canvas
          ref={canvasRef}
          className="sp-canvas"
          aria-label="Simpson's paradox success-rate comparison"
          onPointerDown={(e) => {
            e.preventDefault();
            onPointer(e.clientX, e.clientY);
          }}
          onClick={(e) => onPointer(e.clientX, e.clientY)}
        />
        {tabOverlay ? (
          <div className="sp-tablist" role="tablist" aria-label="Chart view">
            <button
              type="button"
              id="sp-tab-overall"
              ref={overallTabRef}
              role="tab"
              className="sp-tab"
              style={tabBtnStyle(tabOverlay.overall)}
              aria-selected={view === "overall"}
              tabIndex={view === "overall" ? 0 : -1}
              onClick={() => selectView("overall")}
              onKeyDown={(e) => onTabKeyDown(e, "overall")}
            >
              <span className="sp-tab__label">Overall</span>
            </button>
            <button
              type="button"
              id="sp-tab-split"
              ref={splitTabRef}
              role="tab"
              className="sp-tab"
              style={tabBtnStyle(tabOverlay.split)}
              aria-selected={view === "split"}
              tabIndex={view === "split" ? 0 : -1}
              onClick={() => selectView("split")}
              onKeyDown={(e) => onTabKeyDown(e, "split")}
            >
              <span className="sp-tab__label">Split by severity</span>
            </button>
          </div>
        ) : null}
      </div>
      <p className="sp-hint">
        Tabs sit on the chart — tap, or Tab to them and use arrows, Enter, or Space to switch views.
      </p>
      <style>{demoChromeCss}{`
        .sp { display: flex; flex-direction: column; gap: 0.45rem; --demo-accent: #2dd4bf; }
        .sp-status { margin: 0; font-size: 0.86rem; line-height: 1.45; color: #cbd5e1; min-height: calc(3 * 1.45em); }
        .sp-hint { margin: 0; font-size: 0.78rem; color: #64748b; }
        .sp-stage { position: relative; width: 100%; }
        .sp-canvas { display: block; width: 100%; max-width: 100%; height: min(46vw, 380px); min-height: 260px; border-radius: 18px; border: 2px solid rgba(45,212,191,0.42); box-shadow: 0 20px 56px rgba(13,148,136,0.22); background: #071018; touch-action: manipulation; cursor: pointer; }
        .sp-tablist { position: absolute; inset: 0; pointer-events: none; margin: 0; padding: 0; list-style: none; }
        .sp-tab {
          position: absolute;
          pointer-events: auto;
          margin: 0;
          padding: 0;
          border: none;
          background: transparent;
          cursor: pointer;
          border-radius: 8px;
          touch-action: manipulation;
        }
        .sp-tab__label {
          position: absolute;
          width: 1px;
          height: 1px;
          padding: 0;
          margin: -1px;
          overflow: hidden;
          clip: rect(0, 0, 0, 0);
          white-space: nowrap;
          border: 0;
        }
        .sp-tab:focus { outline: none; }
        .sp-tab:focus-visible {
          outline: 3px solid #38bdf8;
          outline-offset: 2px;
          box-shadow: 0 0 0 5px rgba(56, 189, 248, 0.45);
        }
        @media (max-width: 559px) {
          .sp-status { font-size: 0.8rem; }
          .sp-canvas { height: min(56vw, 255px); min-height: 220px; }
        }
      `}</style>
    </div>
  );
}