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

const SLUG = "exposure-bias";
/** Cohort tastes A/B first, then flips to E/F after shift. */
const CTR_BEFORE_SHIFT = [0.92, 0.88, 0.2, 0.16, 0.13, 0.11];
const CTR_AFTER_SHIFT = [0.14, 0.12, 0.17, 0.14, 0.93, 0.9];
const TILE_LABELS = ["A", "B", "C", "D", "E", "F"];
/** Mini product hues for feed cards (pair with TILE_LABELS). */
const TILE_SWATCH = ["#a78bfa", "#818cf8", "#38bdf8", "#2dd4bf", "#fbbf24", "#fb923c"];
const LOGGED_PROMOTE: [number, number] = [0, 1];
const HUD_H = 26;
const HUD_BOTTOM_PAD = 8;

export type EbMode = "logged" | "explore";
export type EbPhase = "idle" | "training" | "shift" | "scoring" | "done";

type HitRect = { id: string; x: number; y: number; w: number; h: number };

function avgCtr(indices: number[], afterShift: boolean): number {
  if (indices.length === 0) return 0;
  const table = afterShift ? CTR_AFTER_SHIFT : CTR_BEFORE_SHIFT;
  let s = 0;
  for (const i of indices) s += table[i]!;
  return s / indices.length;
}

function impressionsForMode(mode: EbMode): number[] {
  const imp = [0, 0, 0, 0, 0, 0];
  if (mode === "logged") {
    imp[LOGGED_PROMOTE[0]] = 28;
    imp[LOGGED_PROMOTE[1]] = 24;
    return imp;
  }
  for (let i = 0; i < imp.length; i++) imp[i] = i < 2 ? 14 : 10;
  return imp;
}

function servedTiles(mode: EbMode, cohortShifted: boolean): number[] {
  if (!cohortShifted) {
    return mode === "logged" ? [...LOGGED_PROMOTE] : [0, 1, 2, 3, 4, 5];
  }
  if (mode === "logged") return [...LOGGED_PROMOTE];
  return [4, 5];
}

/** Deploy reward — post-shift uses CTR_AFTER_SHIFT so logged on A/B collapses while explore on E/F wins. */
export function rewardPct(mode: EbMode, cohortShifted: boolean, phase: EbPhase, scoringT: number): number {
  const preDeploy = Math.round(avgCtr(servedTiles(mode, false), false) * 100);
  if (!cohortShifted) {
    if (phase === "idle") return 0;
    return preDeploy;
  }
  const postDeploy = Math.round(avgCtr(servedTiles(mode, true), true) * 100);
  if (phase === "done") return postDeploy;
  if (phase === "scoring") {
    return Math.round(preDeploy + (postDeploy - preDeploy) * Math.min(1, scoringT));
  }
  return preDeploy;
}

function exposedCount(mode: EbMode): number {
  return mode === "logged" ? 2 : 6;
}

export function deriveEbStatus(
  mode: EbMode,
  phase: EbPhase,
  cohortShifted: boolean,
  round: number,
  exposed: number,
  reward: number
): string {
  const path = mode === "logged" ? "Logged bandit only" : "Explore + log counterfactuals";
  const exp = `${exposed}/6`;
  if (phase === "idle") {
    return `${path} — ${exp} tiles in training logs. Tap Train, then Shift and Score.`;
  }
  if (phase === "training") {
    return `${path} — round ${round}: gradients on ${exp} exposed tiles only…`;
  }
  if (phase === "shift") {
    if (cohortShifted) {
      return `${path} — cohort shifted (${exp} logs stale). Tap Score deploy against the new audience.`;
    }
    return `${path} — tap Shift: audience now prefers tiles E & F.`;
  }
  if (phase === "scoring") {
    return `${path} — scoring deploy (${exp} logged) against the new cohort…`;
  }
  if (mode === "logged" && cohortShifted) {
    return `${path} — done: ${exp} exposed, reward ${reward}% — blind to E/F; still promoting A/B.`;
  }
  if (mode === "explore" && cohortShifted) {
    return `${path} — done: ${exp} exposed, reward ${reward}% — exploration logged counterfactuals; ranking could move.`;
  }
  return `${path} — done: ${exp} exposed, reward ${reward}%.`;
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
  panelBottom: number;
  panelLeft: number;
  panelW: number;
  floorY: number;
  charX: number;
  robotZoneRight: number;
  stageLeft: number;
  stageW: number;
  audienceZoneLeft: number;
  audienceZoneW: number;
  shelfY: number;
  shelfH: number;
  tileRowY: number;
  tileW: number;
  tileH: number;
  tileGap: number;
  hudTop: number;
  audienceX: number;
  audienceY: number;
  trainBtn: HitRect;
  shiftBtn: HitRect;
  scoreBtn: HitRect;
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
  const narrow = w < 400;
  const robotBand = panelW * (narrow ? 0.24 : 0.26);
  const audienceBand = panelW * (narrow ? 0.2 : 0.18);
  const robotZoneRight = panelLeft + robotBand;
  const audienceZoneLeft = panelLeft + panelW - audienceBand;
  const audienceZoneW = audienceBand;
  const stageLeft = robotZoneRight + 6;
  const stageW = Math.max(80, audienceZoneLeft - stageLeft - 6);
  const floorY = panelBottom - 10;
  const charX = panelLeft + robotBand * 0.46;
  const btnH = Math.max(44, Math.min(48, h * 0.1));
  const btnGap = 5;
  const btnW = Math.max(58, (panelW - btnGap * 3) / 4);
  const btnRowTop = panelTop + 6;
  const hudTop = panelBottom - HUD_BOTTOM_PAD - HUD_H;
  const stageInnerH = hudTop - btnRowTop - btnH - 14;
  const shelfH = Math.max(36, Math.min(52, stageInnerH * 0.28));
  const tileH = Math.max(32, Math.min(46, stageInnerH * 0.3));
  const shelfY = btnRowTop + btnH + 10;
  const tileRowY = shelfY + shelfH + tileH * 0.55 + 10;
  const audienceY = shelfY + shelfH * 0.42;
  const audienceX = audienceZoneLeft + audienceZoneW * 0.5;
  const tileGap = narrow ? 4 : 6;
  const tileW = Math.max(22, (stageW - tileGap * 5) / 6);
  const trainBtn: HitRect = { id: "train", x: panelLeft, y: btnRowTop, w: btnW, h: btnH };
  const shiftBtn: HitRect = { id: "shift", x: panelLeft + btnW + btnGap, y: btnRowTop, w: btnW, h: btnH };
  const scoreBtn: HitRect = { id: "score", x: panelLeft + (btnW + btnGap) * 2, y: btnRowTop, w: btnW, h: btnH };
  const resetBtn: HitRect = { id: "reset", x: panelLeft + (btnW + btnGap) * 3, y: btnRowTop, w: btnW, h: btnH };
  const hits: HitRect[] = [
    { id: "tab-logged", x: margin, y: tabY, w: tabW, h: tabH },
    { id: "tab-explore", x: margin + tabW + tabGap, y: tabY, w: tabW, h: tabH },
    trainBtn,
    shiftBtn,
    scoreBtn,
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
    panelBottom,
    panelLeft,
    panelW,
    floorY,
    charX,
    robotZoneRight,
    stageLeft,
    stageW,
    audienceZoneLeft,
    audienceZoneW,
    shelfY,
    shelfH,
    tileRowY,
    tileW,
    tileH,
    tileGap,
    hudTop,
    audienceX,
    audienceY,
    trainBtn,
    shiftBtn,
    scoreBtn,
    resetBtn,
  };
}

function drawTabs(ctx: CanvasRenderingContext2D, mode: EbMode, layout: SceneLayout, compact: boolean) {
  const modes: EbMode[] = ["logged", "explore"];
  const labels: Record<EbMode, string[]> = {
    logged: compact ? ["Logged", "bandit"] : ["Logged", "bandit"],
    explore: compact ? ["Explore", "+ log"] : ["Explore", "+ log"],
  };
  const fontPx = 13;
  modes.forEach((m, i) => {
    const x = layout.margin + i * (layout.tabW + 6);
    const active = mode === m;
    if (active && m === "logged") ctx.fillStyle = "#5b21b6";
    else if (active && m === "explore") ctx.fillStyle = "#0f766e";
    else ctx.fillStyle = "#1e293b";
    roundRect(ctx, x, layout.tabY, layout.tabW, layout.tabH, 8);
    ctx.fill();
    ctx.strokeStyle = active ? "#f8fafc" : "#64748b";
    ctx.lineWidth = active ? 2 : 1.5;
    ctx.stroke();
    ctx.fillStyle = active ? "#ffffff" : "#e2e8f0";
    ctx.font = `700 ${fontPx}px system-ui,sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    const lines = labels[m];
    const midY = layout.tabY + layout.tabH / 2;
    ctx.fillText(lines[0], x + layout.tabW / 2, midY - fontPx * 0.52);
    ctx.fillText(lines[1], x + layout.tabW / 2, midY + fontPx * 0.58);
  });
}

function drawBtn(
  ctx: CanvasRenderingContext2D,
  rect: HitRect,
  label: string,
  accent: string,
  disabled?: boolean,
  focused?: boolean
) {
  ctx.fillStyle = disabled ? "#334155" : accent;
  roundRect(ctx, rect.x, rect.y, rect.w, rect.h, 8);
  ctx.fill();
  ctx.strokeStyle = disabled ? "#475569" : "#f1f5f9";
  ctx.lineWidth = focused ? 2.5 : 1.5;
  if (focused) ctx.strokeStyle = "#38bdf8";
  ctx.stroke();
  if (focused) {
    roundRect(ctx, rect.x - 2, rect.y - 2, rect.w + 4, rect.h + 4, 10);
    ctx.strokeStyle = "rgba(56,189,248,0.45)";
    ctx.lineWidth = 3;
    ctx.stroke();
  }
  ctx.fillStyle = disabled ? "#94a3b8" : "#ffffff";
  const fs = rect.w < 64 ? 12 : 13;
  ctx.font = `700 ${fs}px system-ui,sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(label, rect.x + rect.w / 2, rect.y + rect.h / 2);
}

function tileX(layout: SceneLayout, index: number): number {
  const totalW = layout.tileW * 6 + layout.tileGap * 5;
  const start = layout.stageLeft + (layout.stageW - totalW) / 2 + layout.tileW / 2;
  return start + index * (layout.tileW + layout.tileGap);
}

function drawCodeSpotlight(ctx: CanvasRenderingContext2D, cx: number, tileTop: number, tileH: number, alpha: number) {
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.globalCompositeOperation = "screen";
  const tipY = tileTop - tileH * 0.15;
  const g = ctx.createRadialGradient(cx, tipY, 4, cx, tipY + tileH * 1.2, tileH * 1.4);
  g.addColorStop(0, "rgba(253,224,71,0.7)");
  g.addColorStop(1, "rgba(251,191,36,0)");
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.moveTo(cx, tipY);
  ctx.lineTo(cx - tileH * 0.55, tipY + tileH * 1.1);
  ctx.lineTo(cx + tileH * 0.55, tipY + tileH * 1.1);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function drawFeedShelf(
  ctx: CanvasRenderingContext2D,
  layout: SceneLayout,
  pack: ArtPack | null,
  cohortShifted: boolean,
  pulse: number
) {
  const left = layout.stageLeft;
  const top = layout.shelfY;
  const w = layout.stageW;
  const h = layout.shelfH;
  const hero = pack ? assetByFile(pack, "og-hero.webp") : null;
  if (hero) {
    ctx.save();
    roundRect(ctx, left, top, w, h, 8);
    ctx.clip();
    const scale = Math.max(w / hero.img.width, h / hero.img.height) * 1.15;
    const dw = hero.img.width * scale;
    const dh = hero.img.height * scale;
    ctx.globalAlpha = 0.55;
    ctx.drawImage(hero.img, left + (w - dw) * 0.35, top + h - dh + 4, dw, dh);
    ctx.globalAlpha = 1;
    ctx.restore();
  }
  ctx.fillStyle = "rgba(8,15,28,0.72)";
  roundRect(ctx, left, top, w, h, 8);
  ctx.fill();
  ctx.strokeStyle = "rgba(167,139,250,0.35)";
  ctx.lineWidth = 1.5;
  ctx.stroke();

  const cardW = Math.min(38, (w - 8) / 6 - 4);
  const cardH = h - 12;
  const cardGap = (w - cardW * 6) / 7;
  for (let i = 0; i < 6; i++) {
    const cx = left + cardGap + i * (cardW + cardGap) + cardW / 2;
    const cy = top + h / 2 + 2;
    const hot = cohortShifted && (i === 4 || i === 5);
    const lift = hot ? Math.sin(pulse * 2 + i) * 2 : 0;
    ctx.fillStyle = hot ? "rgba(45,212,191,0.35)" : "rgba(30,41,59,0.92)";
    roundRect(ctx, cx - cardW / 2, cy - cardH / 2 + lift, cardW, cardH, 5);
    ctx.fill();
    ctx.strokeStyle = hot ? "rgba(45,212,191,0.85)" : "rgba(100,116,139,0.6)";
    ctx.stroke();
    const sw = TILE_SWATCH[i]!;
    const gx = ctx.createLinearGradient(cx, cy - cardH * 0.35, cx, cy + cardH * 0.2);
    gx.addColorStop(0, sw);
    gx.addColorStop(1, "rgba(15,23,42,0.9)");
    ctx.fillStyle = gx;
    roundRect(ctx, cx - cardW / 2 + 4, cy - cardH / 2 + 5 + lift, cardW - 8, cardH * 0.55, 4);
    ctx.fill();
    ctx.fillStyle = "#f8fafc";
    ctx.font = "bold 11px ui-monospace,monospace";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(TILE_LABELS[i]!, cx, cy + cardH * 0.28 + lift);
  }
  ctx.fillStyle = "rgba(226,232,240,0.75)";
  ctx.font = "600 11px system-ui,sans-serif";
  ctx.textAlign = "left";
  ctx.textBaseline = "top";
  ctx.fillText("live feed", left + 6, top + 4);
}

function drawMiniPerson(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  scale: number,
  shirt: string,
  lookLeft: boolean,
  bob: number
) {
  const s = scale;
  const py = y + bob;
  ctx.fillStyle = "#fcd9b8";
  ctx.beginPath();
  ctx.arc(x, py - 10 * s, 5.5 * s, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = shirt;
  roundRect(ctx, x - 6 * s, py - 4 * s, 12 * s, 14 * s, 3 * s);
  ctx.fill();
  ctx.strokeStyle = "#1e293b";
  ctx.lineWidth = 1.8 * s;
  ctx.beginPath();
  const dir = lookLeft ? -1 : 1;
  ctx.moveTo(x + dir * 4 * s, py);
  ctx.lineTo(x + dir * 11 * s, py - 3 * s);
  ctx.stroke();
}

function drawAudience(ctx: CanvasRenderingContext2D, layout: SceneLayout, cohortShifted: boolean, pulse: number) {
  const cx = layout.audienceX;
  const cy = layout.audienceY;
  const zoneL = layout.audienceZoneLeft + 4;
  const zoneR = layout.panelLeft + layout.panelW - 4;
  ctx.fillStyle = "rgba(15,23,42,0.55)";
  roundRect(ctx, zoneL, layout.shelfY, zoneR - zoneL, layout.shelfH + 10, 8);
  ctx.fill();
  ctx.strokeStyle = cohortShifted ? "rgba(45,212,191,0.5)" : "rgba(148,163,184,0.35)";
  ctx.stroke();

  const rows = cohortShifted ? 2 : 2;
  const cols = cohortShifted ? 2 : 2;
  const shirt = cohortShifted ? "#14b8a6" : "#94a3b8";
  const lookEf = cohortShifted;
  let idx = 0;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const px = cx + (c - 0.5) * 22;
      const py = cy - 8 + r * 22;
      const bob = Math.sin(pulse * 1.6 + idx) * 2.5;
      drawMiniPerson(ctx, px, py, 0.95, shirt, !lookEf, bob);
      idx += 1;
    }
  }
  ctx.fillStyle = cohortShifted ? "#99f6e4" : "#cbd5e1";
  ctx.font = "600 10px system-ui,sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "top";
  ctx.fillText(cohortShifted ? "wants E/F" : "likes A/B", cx, layout.shelfY + 5);
}

function drawTiles(
  ctx: CanvasRenderingContext2D,
  layout: SceneLayout,
  mode: EbMode,
  phase: EbPhase,
  cohortShifted: boolean,
  animImp: number[],
  pack: ArtPack | null,
  pulse: number
) {
  const imp = animImp.length ? animImp : impressionsForMode(mode);
  const maxImp = Math.max(1, ...imp);
  const blind = pack ? assetByFile(pack, "fx-blindfold.webp") : null;
  const exploreFx = pack ? assetByFile(pack, "fx-explore.webp") : null;
  const promoted = LOGGED_PROMOTE;

  for (let i = 0; i < 6; i++) {
    const cx = tileX(layout, i);
    const cy = layout.tileRowY;
    const tileTop = cy - layout.tileH / 2;
    const loggedLit = mode === "logged" && (i === promoted[0] || i === promoted[1]);
    const explored = mode === "explore" && imp[i] > 0;
    const hasData = imp[i] > 0;
    const wantsAttention = cohortShifted && (i === 4 || i === 5);
    const stuckPromote = mode === "logged" && loggedLit && cohortShifted;

    ctx.fillStyle = loggedLit || explored ? "rgba(167,139,250,0.4)" : "rgba(15,23,42,0.94)";
    if (wantsAttention && phase !== "idle") ctx.fillStyle = "rgba(45,212,191,0.35)";
    if (stuckPromote && phase === "done") ctx.fillStyle = "rgba(248,113,113,0.38)";
    roundRect(ctx, cx - layout.tileW / 2, tileTop, layout.tileW, layout.tileH, 6);
    ctx.fill();
    ctx.strokeStyle = wantsAttention && mode === "logged" ? "rgba(45,212,191,0.9)" : loggedLit ? "rgba(253,224,71,0.75)" : "rgba(51,65,85,0.9)";
    ctx.lineWidth = wantsAttention ? 2 : 1;
    ctx.setLineDash(wantsAttention && mode === "logged" ? [4, 3] : []);
    ctx.stroke();
    ctx.setLineDash([]);

    if (mode === "logged" && loggedLit) {
      drawCodeSpotlight(ctx, cx, tileTop, layout.tileH, 0.35 + 0.2 * (imp[i]! / maxImp));
    }
    const showBlind =
      mode === "logged" &&
      !hasData &&
      (phase === "shift" || phase === "scoring" || phase === "done" || phase === "training");
    if (showBlind && blind) {
      const s = (layout.tileH * 0.45) / blind.img.height;
      drawSprite(ctx, blind.img, blind.meta, cx, cy + layout.tileH * 0.22, s);
    }

    ctx.fillStyle = loggedLit || explored ? "#faf5ff" : "#94a3b8";
    ctx.font = "bold 14px ui-monospace,monospace";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(TILE_LABELS[i]!, cx, cy);

    if (explored && exploreFx) {
      const s = layout.tileH / exploreFx.img.height;
      ctx.save();
      ctx.globalAlpha = 0.35 + 0.2 * Math.sin(pulse + i);
      drawSprite(ctx, exploreFx.img, exploreFx.meta, cx, tileTop - layout.tileH * 0.12, s * 0.45);
      ctx.restore();
    }
  }
}

function drawHud(ctx: CanvasRenderingContext2D, layout: SceneLayout, exposed: number, reward: number) {
  const label = `EXPOSED ${exposed}/6   REWARD ${reward}%`;
  ctx.font = "bold 12px ui-monospace, monospace";
  const pad = 8;
  const tw = ctx.measureText(label).width + pad * 2;
  const left = layout.panelLeft + layout.panelW - tw - 4;
  const top = layout.hudTop;
  ctx.fillStyle = "rgba(6,16,24,0.92)";
  roundRect(ctx, left, top, tw, HUD_H, 6);
  ctx.fill();
  ctx.strokeStyle = "rgba(167,139,250,0.45)";
  ctx.stroke();
  ctx.fillStyle = "#e9d5ff";
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  ctx.fillText(label, left + pad, top + 17);
}

function robotPose(mode: EbMode, phase: EbPhase, cohortShifted: boolean): string {
  if (phase === "done" && mode === "explore" && cohortShifted) return "celebrate";
  if (phase === "done" && mode === "logged" && cohortShifted) return "worried";
  if (phase === "training" || phase === "scoring") return "point";
  if (phase === "shift" && cohortShifted) return "worried";
  return "idle";
}

type ControlOverlay = {
  logged: HitRect;
  explore: HitRect;
  train: HitRect;
  shift: HitRect;
  score: HitRect;
  reset: HitRect;
};

export default function ExposureBiasDemo() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const statusElRef = useRef<HTMLParagraphElement>(null);
  const packRef = useRef<ArtPack | null>(null);
  const hitsRef = useRef<HitRect[]>([]);
  const pulseRef = useRef(0);
  const scoringTRef = useRef(0);
  const timersRef = useRef<number[]>([]);
  const [artReady, setArtReady] = useState(false);
  const [mode, setMode] = useState<EbMode>("logged");
  const [phase, setPhase] = useState<EbPhase>("idle");
  const [cohortShifted, setCohortShifted] = useState(false);
  const [round, setRound] = useState(0);
  const [animImp, setAnimImp] = useState<number[]>([]);
  const modeRef = useRef(mode);
  const phaseRef = useRef(phase);
  const cohortRef = useRef(cohortShifted);
  const roundRef = useRef(round);
  const reduced = useReducedMotion() ?? false;
  const [controlOverlay, setControlOverlay] = useState<ControlOverlay | null>(null);
  const loggedTabRef = useRef<HTMLButtonElement>(null);
  const exploreTabRef = useRef<HTMLButtonElement>(null);
  const focusRef = useRef<string | null>(null);

  const clearTimers = useCallback(() => {
    for (const id of timersRef.current) window.clearTimeout(id);
    timersRef.current = [];
  }, []);

  const reset = useCallback(() => {
    clearTimers();
    setPhase("idle");
    phaseRef.current = "idle";
    setCohortShifted(false);
    cohortRef.current = false;
    setRound(0);
    roundRef.current = 0;
    setAnimImp([]);
    scoringTRef.current = 0;
  }, [clearTimers]);

  const selectMode = useCallback(
    (next: EbMode) => {
      modeRef.current = next;
      setMode(next);
      reset();
    },
    [reset]
  );

  const schedule = useCallback((fn: () => void, ms: number) => {
    const id = window.setTimeout(fn, ms);
    timersRef.current.push(id);
  }, []);

  const trainRound = useCallback(() => {
    if (phaseRef.current !== "idle") return;
    clearTimers();
    const r = roundRef.current + 1;
    roundRef.current = r;
    setRound(r);
    setPhase("training");
    phaseRef.current = "training";
    const target = impressionsForMode(modeRef.current);
    if (reduced) {
      setAnimImp(target);
      setPhase("shift");
      phaseRef.current = "shift";
      return;
    }
    setAnimImp([0, 0, 0, 0, 0, 0]);
    let step = 0;
    const tick = () => {
      step += 1;
      setAnimImp(target.map((v) => Math.round(v * Math.min(1, step / 10))));
      if (step < 10) schedule(tick, 80);
      else {
        setAnimImp(target);
        setPhase("shift");
        phaseRef.current = "shift";
      }
    };
    schedule(tick, 60);
  }, [clearTimers, reduced, schedule]);

  const applyShift = useCallback(() => {
    if (phaseRef.current !== "shift" || cohortRef.current) return;
    setCohortShifted(true);
    cohortRef.current = true;
  }, []);

  const scoreDeploy = useCallback(() => {
    if (phaseRef.current !== "shift" || !cohortRef.current) return;
    clearTimers();
    setPhase("scoring");
    phaseRef.current = "scoring";
    scoringTRef.current = 0;
  }, [clearTimers]);

  const paint = useCallback(() => {
    const c = canvasRef.current;
    const pack = packRef.current;
    if (!c) return;
    const ctx = c.getContext("2d");
    if (!ctx) return;
    const w = c.clientWidth;
    const h = c.clientHeight;
    if (w < 2 || h < 2) return;
    const dpr = getCanvasDpr();
    const bw = Math.round(w * dpr);
    const bh = Math.round(h * dpr);
    if (c.width !== bw || c.height !== bh) {
      c.width = bw;
      c.height = bh;
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, bw, bh);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    if (!pack?.ready) {
      drawArtSkeleton(ctx, w, h, "#a78bfa");
      reportStageCharacterMetrics(c, null, w, h);
      return;
    }

    if (phaseRef.current === "scoring" && scoringTRef.current < 1) {
      scoringTRef.current = Math.min(1, scoringTRef.current + (reduced ? 1 : 0.045));
      if (scoringTRef.current >= 1) {
        setPhase("done");
        phaseRef.current = "done";
      }
    }

    const layout = layoutScene(w, h);
    hitsRef.current = layout.hits;
    const compact = w < 360;
    const modeNow = modeRef.current;
    const phaseNow = phaseRef.current;
    const cohortNow = cohortRef.current;
    const exposed = exposedCount(modeNow);
    const reward = rewardPct(modeNow, cohortNow, phaseNow, scoringTRef.current);
    const statusNow = deriveEbStatus(modeNow, phaseNow, cohortNow, roundRef.current, exposed, reward);
    if (statusElRef.current) statusElRef.current.textContent = statusNow;

    const bg = assetByFile(pack, "bg-1-lab.webp");
    if (bg) {
      const scale = Math.max(w / bg.img.width, h / bg.img.height) * 1.08;
      const dw = bg.img.width * scale;
      const dh = bg.img.height * scale;
      ctx.drawImage(bg.img, (w - dw) / 2, h - dh + 2, dw, dh);
    } else {
      const grad = ctx.createLinearGradient(0, 0, 0, h);
      grad.addColorStop(0, "#0f172a");
      grad.addColorStop(1, "#1e1b4b");
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);
    }

    ctx.fillStyle = "rgba(6,10,20,0.5)";
    roundRect(ctx, layout.panelLeft, layout.panelTop, layout.panelW, layout.panelH, 14);
    ctx.fill();

    drawTabs(ctx, modeNow, layout, compact);
    const trainDisabled = phaseNow !== "idle";
    const shiftDisabled = phaseNow !== "shift" || cohortNow;
    const scoreDisabled = phaseNow !== "shift" || !cohortNow;
    drawBtn(ctx, layout.trainBtn, "Train", "#6d28d9", trainDisabled, focusRef.current === "train");
    drawBtn(ctx, layout.shiftBtn, "Shift", "#4338ca", shiftDisabled, focusRef.current === "shift");
    drawBtn(ctx, layout.scoreBtn, "Score", "#0f766e", scoreDisabled, focusRef.current === "score");
    drawBtn(ctx, layout.resetBtn, "Reset", "#475569", false, focusRef.current === "reset");

    const pulse = pulseRef.current;
    drawFeedShelf(ctx, layout, pack, cohortNow, pulse);
    drawAudience(ctx, layout, cohortNow, pulse);
    drawTiles(ctx, layout, modeNow, phaseNow, cohortNow, animImp, pack, pulse);

    const pose = robotPose(modeNow, phaseNow, cohortNow);
    const sprite = assetByFile(pack, `robot-${pose}.webp`) ?? assetByFile(pack, "robot-idle.webp");
    let charBounds: SpriteBounds | null = null;
    if (sprite) {
      const bob = reduced ? 0 : Math.sin(pulse * 2) * 4;
      const tall = w > 800;
      let scale = (h * (tall ? 0.32 : 0.3)) / sprite.img.height;
      const minScale = (h * 0.26) / sprite.img.height;
      const maxRight = layout.robotZoneRight - 4;
      const minTop = layout.panelTop + 22;
      for (let i = 0; i < 10; i++) {
        const b = spriteBounds(sprite.img, sprite.meta, layout.charX, layout.floorY + bob, scale);
        if (b.right <= maxRight && b.top >= minTop && b.bottom <= layout.floorY + 4) break;
        scale = Math.max(minScale, scale * 0.9);
      }
      drawSprite(ctx, sprite.img, sprite.meta, layout.charX, layout.floorY + bob, scale);
      charBounds = spriteBounds(sprite.img, sprite.meta, layout.charX, layout.floorY + bob, scale);
    }
    reportStageCharacterMetrics(c, charBounds, w, h);

    const hudReward = phaseNow === "idle" && !cohortNow ? 0 : reward;
    drawHud(ctx, layout, exposed, hudReward);

    c.dataset.dtEbMode = modeNow;
    c.dataset.dtEbPhase = phaseNow;
    c.dataset.dtEbCohort = cohortNow ? "1" : "0";
    c.dataset.dtEbRound = String(roundRef.current);
    c.dataset.dtEbExposed = String(exposed);
    c.dataset.dtEbReward = String(phaseNow === "done" ? reward : 0);
    c.dataset.dtEbBlind =
      modeNow === "logged" && cohortNow && phaseNow === "done" && exposed < 6 ? "1" : "0";
    c.dataset.dtEbStatus = statusNow;
    c.dataset.dtHits = JSON.stringify(layout.hits);
    c.dataset.dtEbHudTop = String(layout.hudTop);
    c.dataset.dtEbTileRow = String(layout.tileRowY);
  }, [animImp, artReady, mode, phase, cohortShifted, round, reduced]);

  useEffect(() => {
    let cancelled = false;
    loadArtPack(SLUG, { includeOg: true })
      .then((pack) => {
        if (cancelled) return;
        packRef.current = pack;
        setArtReady(true);
      })
      .catch(() => setArtReady(true));
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    modeRef.current = mode;
  }, [mode]);
  useEffect(() => {
    phaseRef.current = phase;
  }, [phase]);
  useEffect(() => {
    cohortRef.current = cohortShifted;
  }, [cohortShifted]);
  useEffect(() => {
    roundRef.current = round;
  }, [round]);
  useEffect(() => () => clearTimers(), [clearTimers]);

  const syncOverlay = useCallback((ww: number, hh: number) => {
    if (ww < 2) return;
    const layout = layoutScene(ww, hh);
    setControlOverlay({
      logged: layout.hits[0]!,
      explore: layout.hits[1]!,
      train: layout.trainBtn,
      shift: layout.shiftBtn,
      score: layout.scoreBtn,
      reset: layout.resetBtn,
    });
  }, []);

  useEffect(() => {
    const c = canvasRef.current;
    if (!c) return;
    const resize = () => {
      const w = c.clientWidth;
      const h = c.clientHeight;
      if (w < 2 || h < 2) return;
      syncOverlay(w, h);
      paint();
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(c);
    let raf = 0;
    const tick = () => {
      pulseRef.current += reduced ? 0.03 : 0.06;
      paint();
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
    };
  }, [paint, reduced, syncOverlay]);

  const hitTest = useCallback((clientX: number, clientY: number) => {
    const c = canvasRef.current;
    if (!c) return null;
    const rect = c.getBoundingClientRect();
    const scaleX = c.clientWidth / rect.width;
    const scaleY = c.clientHeight / rect.height;
    const x = (clientX - rect.left) * scaleX;
    const y = (clientY - rect.top) * scaleY;
    for (const hit of hitsRef.current) {
      if (x >= hit.x && x <= hit.x + hit.w && y >= hit.y && y <= hit.y + hit.h) return hit.id;
    }
    return null;
  }, []);

  const onPointer = useCallback(
    (clientX: number, clientY: number) => {
      const id = hitTest(clientX, clientY);
      if (id === "tab-logged") selectMode("logged");
      if (id === "tab-explore") selectMode("explore");
      if (id === "train") trainRound();
      if (id === "shift") applyShift();
      if (id === "score") scoreDeploy();
      if (id === "reset") reset();
    },
    [applyShift, hitTest, reset, scoreDeploy, selectMode, trainRound]
  );

  const hitStyle = (rect: HitRect) =>
    ({
      left: `${rect.x}px`,
      top: `${rect.y}px`,
      width: `${rect.w}px`,
      height: `${rect.h}px`,
    }) as const;

  return (
    <div className="dt-demo-root eb">
      <p className="eb-status" ref={statusElRef} aria-live="polite" />
      <div className="eb-stage">
        <canvas
          ref={canvasRef}
          className="eb-canvas"
          aria-label="Exposure bias simulation: logged bandit training versus exploration with counterfactual logs"
          onPointerDown={(e) => {
            if (e.button !== 0) return;
            e.preventDefault();
            onPointer(e.clientX, e.clientY);
          }}
          onClick={(e) => onPointer(e.clientX, e.clientY)}
        />
        {controlOverlay ? (
          <div className="eb-controls" role="group" aria-label="Exposure bias demo controls">
            <div className="eb-tablist" role="tablist" aria-label="Training policy">
              <button
                type="button"
                ref={loggedTabRef}
                role="tab"
                className="eb-hit"
                style={hitStyle(controlOverlay.logged)}
                aria-selected={mode === "logged"}
                tabIndex={mode === "logged" ? 0 : -1}
                onClick={() => selectMode("logged")}
              >
                <span className="eb-sr">Logged bandit only</span>
              </button>
              <button
                type="button"
                ref={exploreTabRef}
                role="tab"
                className="eb-hit"
                style={hitStyle(controlOverlay.explore)}
                aria-selected={mode === "explore"}
                tabIndex={mode === "explore" ? 0 : -1}
                onClick={() => selectMode("explore")}
              >
                <span className="eb-sr">Explore and log counterfactuals</span>
              </button>
            </div>
            <button type="button" className="eb-hit" style={hitStyle(controlOverlay.train)} onClick={() => trainRound()}>
              <span className="eb-sr">Train round</span>
            </button>
            <button type="button" className="eb-hit" style={hitStyle(controlOverlay.shift)} onClick={() => applyShift()}>
              <span className="eb-sr">Cohort shift</span>
            </button>
            <button type="button" className="eb-hit" style={hitStyle(controlOverlay.score)} onClick={() => scoreDeploy()}>
              <span className="eb-sr">Score deploy</span>
            </button>
            <button type="button" className="eb-hit" style={hitStyle(controlOverlay.reset)} onClick={() => reset()}>
              <span className="eb-sr">Reset</span>
            </button>
          </div>
        ) : null}
      </div>
      <style>{demoChromeCss}{`
        .eb { display: flex; flex-direction: column; gap: 0.5rem; --demo-accent: #a78bfa; }
        .eb-status { margin: 0; order: -1; font-size: 0.86rem; line-height: 1.45; color: #cbd5e1; min-height: calc(3 * 1.45em); }
        .eb-stage { position: relative; width: 100%; }
        .eb-canvas { display: block; width: 100%; max-width: 100%; height: min(52vw, 420px); min-height: 300px; border-radius: 18px; border: 2px solid rgba(167,139,250,0.42); box-shadow: 0 24px 64px rgba(76,29,149,0.22); background: #060d14; touch-action: manipulation; cursor: pointer; box-sizing: border-box; }
        .eb-controls { position: absolute; inset: 0; pointer-events: none; }
        .eb-tablist { position: absolute; inset: 0; pointer-events: none; }
        .eb-hit { position: absolute; pointer-events: auto; margin: 0; padding: 0; border: none; background: transparent; cursor: pointer; border-radius: 8px; touch-action: manipulation; }
        .eb-hit:focus-visible { outline: 3px solid #38bdf8; outline-offset: 2px; box-shadow: 0 0 0 5px rgba(56,189,248,0.45); }
        .eb-sr { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip: rect(0,0,0,0); white-space: nowrap; border: 0; }
        @media (max-width: 559px) {
          .eb-status { font-size: 0.8rem; }
          .eb-canvas { height: min(78vw, 380px); min-height: 320px; }
        }
      `}</style>
    </div>
  );
}