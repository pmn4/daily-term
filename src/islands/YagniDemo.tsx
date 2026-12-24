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

const SLUG = "yagni";

export type YgMode = "yagni" | "speculate";
export type YgStory = "csv" | "prefs";

type BuildSnapshot = { loc: number; layers: number; shipped: boolean; label: string };

export const YG_SNAPSHOTS: Record<YgStory, Record<YgMode, BuildSnapshot>> = {
  csv: {
    yagni: { loc: 18, layers: 1, shipped: true, label: "CSV endpoint" },
    speculate: { loc: 412, layers: 8, shipped: false, label: "Generic export framework" },
  },
  prefs: {
    yagni: { loc: 24, layers: 1, shipped: true, label: "Single-tenant prefs" },
    speculate: { loc: 680, layers: 11, shipped: false, label: "Plugin prefs host" },
  },
};

export function deriveYagniStatus(mode: YgMode, story: YgStory, snap: BuildSnapshot): string {
  const loc = Math.round(snap.loc);
  const layers = Math.round(snap.layers);
  if (mode === "yagni") {
    return `YAGNI: shipped ${snap.label} (~${loc} LOC, ${layers} layer) — need met, no speculative shelf.`;
  }
  if (snap.shipped) {
    return `Speculative build still marked shipped — status should disagree with stage.`;
  }
  return `Speculating on "${snap.label}": ~${loc} LOC, ${layers} layers, not shipped — YAGNI says wait for the real ask.`;
}

type HitRect = { id: string; x: number; y: number; w: number; h: number };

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

function layoutScene(w: number, h: number) {
  const margin = Math.max(8, w * 0.03);
  const tabH = Math.max(44, Math.min(48, h * 0.12));
  const tabsY = margin;
  const tabGap = w < 360 ? 4 : 6;
  const tabW = Math.max(72, (w - margin * 2 - tabGap) / 2);
  const tabsX = margin;
  const storyY = tabsY + tabH + 6;
  const storyH = Math.max(36, Math.min(40, h * 0.1));
  const storyGap = 6;
  const storyW = Math.max(64, (w - margin * 2 - storyGap) / 2);
  const panelTop = storyY + storyH + 8;
  const panelBottom = h - margin - 2;
  const panelH = Math.max(80, panelBottom - panelTop);
  const panelLeft = margin;
  const panelW = w - margin * 2;
  const floorY = panelBottom - 4;
  const charX = panelLeft + Math.min(panelW * 0.18, 72);
  const compactTabs = w < 400;
  const wideDesktop = w >= 560;
  const hudColumnW = Math.min(compactTabs ? 104 : 136, panelW * (compactTabs ? 0.35 : 0.31));
  const hits: HitRect[] = [
    { id: "tab-yagni", x: tabsX, y: tabsY, w: tabW, h: tabH },
    { id: "tab-speculate", x: tabsX + tabW + tabGap, y: tabsY, w: tabW, h: tabH },
    { id: "story-csv", x: margin, y: storyY, w: storyW, h: storyH },
    { id: "story-prefs", x: margin + storyW + storyGap, y: storyY, w: storyW, h: storyH },
  ];
  return {
    margin,
    tabH,
    tabsY,
    tabW,
    tabsX,
    tabGap,
    storyY,
    storyH,
    storyW,
    panelTop,
    panelH,
    panelLeft,
    panelW,
    floorY,
    charX,
    hudColumnW,
    wideDesktop,
    compactTabs,
    hits,
  };
}

function tabLabel(mode: YgMode, compact: boolean): string[] {
  if (mode === "yagni") return compact ? ["Ship", "now"] : ["Ship", "now (YAGNI)"];
  return compact ? ["Speculate"] : ["Speculate", "ahead"];
}

function storyLabel(story: YgStory, compact: boolean): string {
  if (story === "csv") return compact ? "CSV ask" : "Export CSV ask";
  return compact ? "Prefs ask" : "Prefs someday?";
}

function drawTabs(ctx: CanvasRenderingContext2D, mode: YgMode, layout: ReturnType<typeof layoutScene>) {
  const modes: YgMode[] = ["yagni", "speculate"];
  const fontPx = layout.compactTabs ? 9 : 12;
  const lineH = fontPx + 2;
  modes.forEach((m, i) => {
    const x = layout.tabsX + i * (layout.tabW + layout.tabGap);
    const y = layout.tabsY;
    const active = mode === m;
    ctx.fillStyle = active ? "rgba(52,211,153,0.82)" : "rgba(30,41,59,0.96)";
    if (m === "speculate" && active) ctx.fillStyle = "rgba(251,191,36,0.78)";
    roundRect(ctx, x, y, layout.tabW, layout.tabH, 8);
    ctx.fill();
    ctx.strokeStyle = active ? "rgba(240,253,244,0.9)" : "rgba(148,163,184,0.65)";
    ctx.lineWidth = active ? 2 : 1.5;
    ctx.stroke();
    ctx.fillStyle = active ? "#ecfdf5" : "#cbd5e1";
    ctx.font = `600 ${fontPx}px system-ui,sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    const lines = tabLabel(m, layout.compactTabs);
    const blockH = lines.length * lineH;
    const startY = y + layout.tabH / 2 - blockH / 2 + lineH / 2;
    lines.forEach((line, li) => {
      ctx.fillText(line, x + layout.tabW / 2, startY + li * lineH);
    });
  });
}

function drawStoryChips(ctx: CanvasRenderingContext2D, story: YgStory, layout: ReturnType<typeof layoutScene>) {
  const stories: YgStory[] = ["csv", "prefs"];
  stories.forEach((s, i) => {
    const x = layout.margin + i * (layout.storyW + 6);
    const y = layout.storyY;
    const active = story === s;
    ctx.fillStyle = active ? "rgba(15,23,42,0.94)" : "rgba(15,23,42,0.88)";
    roundRect(ctx, x, y, layout.storyW, layout.storyH, 7);
    ctx.fill();
    ctx.strokeStyle = active ? "rgba(52,211,153,0.85)" : "rgba(100,116,139,0.72)";
    ctx.lineWidth = active ? 2 : 1;
    ctx.stroke();
    ctx.fillStyle = active ? "#a7f3d0" : "#94a3b8";
    const fs = layout.compactTabs ? 8 : 10;
    ctx.font = `600 ${fs}px system-ui,sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(storyLabel(s, layout.compactTabs), x + layout.storyW / 2, y + layout.storyH / 2);
  });
}

function layerNames(mode: YgMode, maxBlocks: number): string[] {
  if (mode === "yagni") return [""];
  const base = [
    "AbstractHost",
    "Factory",
    "Registry",
    "Adapter",
    "PluginBus",
    "Serializer",
    "Migration",
    "CLI",
    "Cache",
    "Telemetry",
    "Admin UI",
  ];
  return Array.from({ length: maxBlocks }, (_, i) => base[i] ?? `L${i + 1}`);
}

/** Break title into lines that fit hud width — full words on compact mobile. ~Nas (probably) */
function wrapHudTitle(
  ctx: CanvasRenderingContext2D,
  title: string,
  maxW: number,
  maxLines: number
): string[] {
  const words = title.split(/\s+/);
  const lines: string[] = [];
  let current = "";
  for (const word of words) {
    const trial = current ? `${current} ${word}` : word;
    if (ctx.measureText(trial).width <= maxW) {
      current = trial;
      continue;
    }
    if (current) lines.push(current);
    current = word;
    if (lines.length >= maxLines - 1) break;
  }
  if (current && lines.length < maxLines) lines.push(current);
  if (lines.length === 0) lines.push(title);
  return lines;
}

function drawStackBlocks(
  ctx: CanvasRenderingContext2D,
  layout: ReturnType<typeof layoutScene>,
  snap: BuildSnapshot,
  mode: YgMode,
  t: number
) {
  const pad = 8;
  const px = layout.panelLeft + pad;
  const py = layout.panelTop + pad;
  const pw = layout.panelW - pad * 2;
  const ph = layout.panelH - pad * 2;
  const compact = layout.compactTabs;
  roundRect(ctx, px - 4, py - 4, pw + 8, ph + 8, 12);
  ctx.fillStyle = "rgba(2,8,23,0.82)";
  ctx.fill();
  ctx.strokeStyle = "rgba(148,163,184,0.35)";
  ctx.stroke();

  const hudW = layout.hudColumnW;
  const stackLeft = px + hudW + (compact ? 6 : 10);
  const stackW = Math.max(52, px + pw - stackLeft - 4);
  const stackTopMin = py + 4;
  const stackTop = stackTopMin;
  const stackBottom = py + ph - 8;
  const stackInnerH = Math.max(40, stackBottom - stackTop);
  const maxBlocks = Math.min(12, Math.max(1, snap.layers));
  const barGap = compact ? 2 : 3;
  const minBarH = compact ? 9 : 11;
  const maxBarH = compact ? 14 : 18;
  const labelFs = compact ? 7 : 8;

  const absoluteMinBarH = compact ? 6 : 7;
  const singleNeedAtMin = minBarH * maxBlocks + barGap * Math.max(0, maxBlocks - 1);
  const twoColStackMinW = 44 * 2 + 6;
  // Switch to two columns whenever single-column min-height bars won't fit (not only >=560px).
  const useTwoCol =
    stackW >= twoColStackMinW &&
    (singleNeedAtMin > stackInnerH || (!compact && (layout.wideDesktop && maxBlocks > 6)));
  const rowsInTallestCol = useTwoCol ? Math.ceil(maxBlocks / 2) : maxBlocks;
  let blockH = (stackInnerH - barGap * Math.max(0, rowsInTallestCol - 1)) / rowsInTallestCol;
  blockH = Math.max(absoluteMinBarH, Math.min(maxBarH, blockH));

  const colGap = useTwoCol ? 6 : 0;
  const colW = useTwoCol ? Math.max(44, (stackW - colGap) / 2) : stackW;
  const names: string[] = mode === "yagni" ? [snap.label] : layerNames(mode, maxBlocks);

  const paintBar = (i: number, x: number, w: number, y: number, bh: number) => {
    const barFill =
      mode === "yagni" ? "#34d399" : i < 2 ? "#b45309" : i < 4 ? "#334155" : "#1e293b";
    roundRect(ctx, x, y, w, bh, 3);
    ctx.fillStyle = barFill;
    ctx.fill();
    ctx.strokeStyle = mode === "yagni" ? "rgba(16,185,129,0.5)" : "rgba(148,163,184,0.35)";
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.fillStyle = mode === "yagni" ? "#052e16" : "#f8fafc";
    ctx.font = `600 ${labelFs}px ui-monospace,monospace`;
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    const nm = names[i] ?? `L${i + 1}`;
    const clip = w - 6;
    let text = nm;
    while (text.length > 2 && ctx.measureText(text).width > clip) {
      text = text.slice(0, -2);
    }
    if (text !== nm && text.length > 1) text += "…";
    ctx.fillText(text, x + 4, y + bh / 2);
  };

  const splitAt = useTwoCol ? Math.ceil(maxBlocks / 2) : maxBlocks;

  const stackCol = (indices: number[], colX: number) => {
    let cursor = stackBottom;
    for (const i of indices) {
      const grow = mode === "speculate" ? Math.min(1, t * 1.2 + i * 0.04) : 1;
      const bh = blockH * grow;
      cursor -= bh;
      let y = cursor;
      let drawH = bh;
      if (y < stackTopMin) {
        drawH = Math.max(absoluteMinBarH, bh - (stackTopMin - y));
        y = stackTopMin;
      }
      paintBar(i, colX, colW, y, drawH);
      cursor -= barGap;
    }
  };

  if (useTwoCol) {
    const leftIdx = Array.from({ length: splitAt }, (_, k) => k);
    const rightIdx = Array.from({ length: maxBlocks - splitAt }, (_, k) => k + splitAt);
    stackCol(leftIdx, stackLeft);
    stackCol(rightIdx, stackLeft + colW + colGap);
  } else {
    stackCol(Array.from({ length: maxBlocks }, (_, k) => k), stackLeft);
  }

  ctx.save();
  ctx.beginPath();
  ctx.rect(px, py, hudW, ph);
  ctx.clip();
  const titleMaxW = hudW - 8;
  let titleFs = compact ? 8 : 10;
  const titleLineH = titleFs + 2;
  const titleMaxLines = compact ? 2 : 1;
  ctx.fillStyle = "#e2e8f0";
  ctx.font = `700 ${titleFs}px system-ui,sans-serif`;
  ctx.textAlign = "left";
  ctx.textBaseline = "top";
  let titleLines = wrapHudTitle(ctx, snap.label, titleMaxW, titleMaxLines);
  if (
    !compact &&
    titleLines.length === 1 &&
    ctx.measureText(snap.label).width > titleMaxW
  ) {
    titleFs = 9;
    ctx.font = `700 ${titleFs}px system-ui,sans-serif`;
    titleLines = wrapHudTitle(ctx, snap.label, titleMaxW, 1);
  }
  let titleY = py + 6;
  for (const line of titleLines) {
    ctx.fillText(line, px + 4, titleY);
    titleY += titleLineH;
  }
  ctx.fillStyle = snap.shipped ? "#34d399" : "#fbbf24";
  ctx.font = `600 ${compact ? 8 : 9}px ui-monospace,monospace`;
  ctx.textBaseline = "top";
  const badge = snap.shipped ? "SHIPPED" : "SHELFED";
  const badgeY = compact ? Math.max(py + 22, titleY + 1) : py + 22;
  ctx.fillText(badge, px + 4, badgeY);
  ctx.fillStyle = "#94a3b8";
  ctx.font = `600 ${compact ? 7 : 8}px ui-monospace,monospace`;
  const meta = `~${Math.round(snap.loc)} LOC · ${snap.layers}L`;
  ctx.fillText(meta, px + 4, badgeY + (compact ? 12 : 14));
  ctx.restore();
}

function developerFile(mode: YgMode, shipped: boolean): string {
  if (mode === "yagni" && shipped) return "developer-ship.webp";
  if (mode === "yagni") return "developer-balanced.webp";
  return "developer-stress.webp";
}

function lerp(a: number, b: number, t: number) {
  return a + (b - a) * t;
}

export default function YagniDemo() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const statusElRef = useRef<HTMLParagraphElement>(null);
  const reduced = useReducedMotion() ?? false;
  const [mode, setMode] = useState<YgMode>("yagni");
  const [story, setStory] = useState<YgStory>("csv");
  const [artReady, setArtReady] = useState(false);
  const packRef = useRef<ArtPack | null>(null);
  const modeRef = useRef(mode);
  const storyRef = useRef(story);
  const metricsRef = useRef<BuildSnapshot>({ ...YG_SNAPSHOTS.csv.yagni });
  const targetRef = useRef<BuildSnapshot>({ ...YG_SNAPSHOTS.csv.yagni });
  const animTRef = useRef(1);
  const hitsRef = useRef<HitRect[]>([]);
  const [tabOverlay, setTabOverlay] = useState<{ yagni: HitRect; speculate: HitRect } | null>(null);
  const [storyOverlay, setStoryOverlay] = useState<{ csv: HitRect; prefs: HitRect } | null>(null);
  const yagniTabRef = useRef<HTMLButtonElement>(null);
  const speculateTabRef = useRef<HTMLButtonElement>(null);

  modeRef.current = mode;
  storyRef.current = story;

  const syncOverlay = useCallback((w: number, h: number) => {
    if (w < 2) return;
    const layout = layoutScene(w, h);
    setTabOverlay({ yagni: layout.hits[0]!, speculate: layout.hits[1]! });
    setStoryOverlay({ csv: layout.hits[2]!, prefs: layout.hits[3]! });
  }, []);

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

  const applyTarget = useCallback((nextMode: YgMode, nextStory: YgStory) => {
    targetRef.current = { ...YG_SNAPSHOTS[nextStory][nextMode] };
    animTRef.current = reduced ? 1 : 0;
    if (reduced) metricsRef.current = { ...targetRef.current };
  }, [reduced]);

  const selectMode = useCallback(
    (next: YgMode) => {
      modeRef.current = next;
      setMode(next);
      applyTarget(next, storyRef.current);
    },
    [applyTarget]
  );

  const selectStory = useCallback(
    (next: YgStory) => {
      storyRef.current = next;
      setStory(next);
      applyTarget(modeRef.current, next);
    },
    [applyTarget]
  );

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
      drawArtSkeleton(ctx, ww, hh, "#34d399");
      reportStageCharacterMetrics(c, null, ww, hh);
      return;
    }

    const target = targetRef.current;
    if (!reduced && animTRef.current < 1) {
      animTRef.current = Math.min(1, animTRef.current + 0.06);
      const t = animTRef.current;
      const cur = metricsRef.current;
      metricsRef.current = {
        ...target,
        loc: lerp(cur.loc, target.loc, t),
        layers: Math.round(lerp(cur.layers, target.layers, t)),
      };
    } else {
      metricsRef.current = { ...target };
    }

    const layout = layoutScene(ww, hh);
    hitsRef.current = layout.hits;
    const snap = metricsRef.current;

    drawBackdrop(ctx, pack, ww, hh);
    drawTabs(ctx, modeRef.current, layout);
    drawStoryChips(ctx, storyRef.current, layout);
    drawStackBlocks(ctx, layout, snap, modeRef.current, animTRef.current);

    const poseFile = developerFile(modeRef.current, snap.shipped);
    const dev = assetByFile(pack, poseFile) ?? assetByFile(pack, "developer-idle.webp");
    let charBounds: SpriteBounds | null = null;
    if (dev) {
      const stressPose = modeRef.current === "speculate";
      const desktopWide = layout.wideDesktop;
      let targetFrac = 0.34 + Math.min(0.08, ww / 4000);
      if (stressPose && desktopWide) targetFrac = 0.27;
      let scale = (hh * targetFrac) / dev.img.height;
      const minScale = (hh * (stressPose && desktopWide ? 0.2 : 0.22)) / dev.img.height;
      const hudTextFloor = layout.panelTop + (layout.compactTabs ? 42 : 48);
      for (let i = 0; i < 16; i++) {
        const b = spriteBounds(dev.img, dev.meta, layout.charX, layout.floorY, scale);
        const panelBox = {
          left: layout.panelLeft,
          top: layout.panelTop,
          right: layout.panelLeft + layout.panelW * 0.4,
          bottom: layout.floorY,
        };
        const clearsHud = !stressPose || !desktopWide || b.top >= hudTextFloor;
        if (
          b.left >= panelBox.left &&
          b.right <= panelBox.right &&
          b.bottom <= layout.floorY + 2 &&
          clearsHud
        ) {
          break;
        }
        scale = Math.max(minScale, scale * 0.92);
      }
      drawSprite(ctx, dev.img, dev.meta, layout.charX, layout.floorY, scale);
      charBounds = spriteBounds(dev.img, dev.meta, layout.charX, layout.floorY, scale);
    }
    reportStageCharacterMetrics(c, charBounds, ww, hh);

    const statusNow = deriveYagniStatus(modeRef.current, storyRef.current, snap);
    if (statusElRef.current) statusElRef.current.textContent = statusNow;

    c.dataset.dtYgMode = modeRef.current;
    c.dataset.dtYgStory = storyRef.current;
    c.dataset.dtYgLoc = String(Math.round(snap.loc));
    c.dataset.dtYgLayers = String(Math.round(snap.layers));
    c.dataset.dtYgShipped = snap.shipped ? "1" : "0";
    c.dataset.dtYgStatus = statusNow;
    c.dataset.dtHits = JSON.stringify(layout.hits);
  }, [artReady, mode, story, reduced]);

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
      syncOverlay(r.width, r.height);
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
  }, [paint, syncOverlay]);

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
      if (id === "tab-yagni") selectMode("yagni");
      if (id === "tab-speculate") selectMode("speculate");
      if (id === "story-csv") selectStory("csv");
      if (id === "story-prefs") selectStory("prefs");
    },
    [hitTest, selectMode, selectStory]
  );

  const onModeTabKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLButtonElement>, which: YgMode) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        selectMode(which);
        return;
      }
      if (e.key === "ArrowRight" && which === "yagni") {
        e.preventDefault();
        speculateTabRef.current?.focus();
        selectMode("speculate");
      }
      if (e.key === "ArrowLeft" && which === "speculate") {
        e.preventDefault();
        yagniTabRef.current?.focus();
        selectMode("yagni");
      }
    },
    [selectMode]
  );

  const hitStyle = (rect: HitRect) =>
    ({
      left: `${rect.x}px`,
      top: `${rect.y}px`,
      width: `${rect.w}px`,
      height: `${rect.h}px`,
    }) as const;

  return (
    <div className="dt-demo-root yg">
      <p className="yg-status" ref={statusElRef} aria-live="polite" />
      <div className="yg-stage">
        <canvas
          ref={canvasRef}
          className="yg-canvas"
          aria-label="YAGNI build path comparison"
          onPointerDown={(e) => {
            e.preventDefault();
            onPointer(e.clientX, e.clientY);
          }}
          onClick={(e) => onPointer(e.clientX, e.clientY)}
        />
        {tabOverlay ? (
          <div className="yg-tablist" role="tablist" aria-label="Build strategy">
            <button
              type="button"
              id="yg-tab-yagni"
              ref={yagniTabRef}
              role="tab"
              className="yg-hit"
              style={hitStyle(tabOverlay.yagni)}
              aria-selected={mode === "yagni"}
              tabIndex={mode === "yagni" ? 0 : -1}
              onClick={() => selectMode("yagni")}
              onKeyDown={(e) => onModeTabKeyDown(e, "yagni")}
            >
              <span className="yg-sr">Ship now (YAGNI)</span>
            </button>
            <button
              type="button"
              id="yg-tab-speculate"
              ref={speculateTabRef}
              role="tab"
              className="yg-hit"
              style={hitStyle(tabOverlay.speculate)}
              aria-selected={mode === "speculate"}
              tabIndex={mode === "speculate" ? 0 : -1}
              onClick={() => selectMode("speculate")}
              onKeyDown={(e) => onModeTabKeyDown(e, "speculate")}
            >
              <span className="yg-sr">Speculate ahead</span>
            </button>
          </div>
        ) : null}
        {storyOverlay ? (
          <div className="yg-storylist" role="group" aria-label="User story">
            <button
              type="button"
              id="yg-story-csv"
              className="yg-hit"
              style={hitStyle(storyOverlay.csv)}
              aria-pressed={story === "csv"}
              onClick={() => selectStory("csv")}
            >
              <span className="yg-sr">Export CSV ask</span>
            </button>
            <button
              type="button"
              id="yg-story-prefs"
              className="yg-hit"
              style={hitStyle(storyOverlay.prefs)}
              aria-pressed={story === "prefs"}
              onClick={() => selectStory("prefs")}
            >
              <span className="yg-sr">Prefs someday ask</span>
            </button>
          </div>
        ) : null}
      </div>
      <p className="yg-hint">Same user ask — compare shipping the narrow fix vs stocking a speculative warehouse.</p>
      <style>{demoChromeCss}{`
        .yg { display: flex; flex-direction: column; gap: 0.45rem; --demo-accent: #34d399; }
        .yg-status {
          margin: 0; font-size: 0.86rem; line-height: 1.45; color: #cbd5e1;
          min-height: calc(2 * 1.45em); max-height: calc(2 * 1.45em); overflow: hidden;
        }
        .yg-hint { margin: 0; font-size: 0.78rem; color: #64748b; }
        .yg-stage { position: relative; width: 100%; }
        .yg-canvas {
          display: block; width: 100%; max-width: 100%;
          height: 268px; min-height: 268px; max-height: 268px;
          border-radius: 18px; border: 2px solid rgba(52,211,153,0.42);
          box-shadow: 0 20px 56px rgba(6,78,59,0.22); background: #071018;
          touch-action: manipulation; cursor: pointer;
        }
        .yg-tablist, .yg-storylist { position: absolute; inset: 0; pointer-events: none; }
        .yg-hit {
          position: absolute; pointer-events: auto; margin: 0; padding: 0;
          border: none; background: transparent; cursor: pointer; border-radius: 8px;
          touch-action: manipulation;
        }
        .yg-hit:focus-visible {
          outline: 3px solid #38bdf8; outline-offset: 2px;
          box-shadow: 0 0 0 5px rgba(56,189,248,0.45);
        }
        .yg-sr {
          position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px;
          overflow: hidden; clip: rect(0,0,0,0); white-space: nowrap; border: 0;
        }
        @media (max-width: 389px) {
          .yg-status { font-size: 0.76rem; min-height: calc(3 * 1.45em); max-height: calc(3 * 1.45em); }
        }
        @media (max-width: 559px) {
          .yg-status { font-size: 0.8rem; }
        }
      `}</style>
    </div>
  );
}