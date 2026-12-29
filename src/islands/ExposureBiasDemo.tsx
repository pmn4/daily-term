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
/** Six candidate items; after a cohort shift, the best arms move to the right. */
const TRUE_CTR = [0.74, 0.71, 0.14, 0.11, 0.93, 0.9];
const TILE_LABELS = ["A", "B", "C", "D", "E", "F"];
const HUD_H = 26;
const HUD_BOTTOM_PAD = 8;

export type EbMode = "logged" | "explore";
export type EbPhase = "idle" | "training" | "shift" | "scoring" | "done";

type HitRect = { id: string; x: number; y: number; w: number; h: number };

function bestTiles(cohortShifted: boolean): number[] {
  const scores = TRUE_CTR.map((ctr, i) => ({ i, ctr }));
  scores.sort((a, b) => b.ctr - a.ctr);
  if (!cohortShifted) return [scores[0].i, scores[1].i];
  return [4, 5];
}

function impressionsForMode(mode: EbMode, cohortShifted: boolean): number[] {
  const imp = [0, 0, 0, 0, 0, 0];
  if (mode === "logged") {
    const [a, b] = bestTiles(false);
    imp[a] = 28;
    imp[b] = 24;
    return imp;
  }
  for (let i = 0; i < imp.length; i++) imp[i] = i < 2 ? 14 : 10;
  return imp;
}

function rewardPct(mode: EbMode, cohortShifted: boolean): number {
  const imp = impressionsForMode(mode, cohortShifted);
  let num = 0;
  let den = 0;
  for (let i = 0; i < imp.length; i++) {
    num += imp[i] * TRUE_CTR[i];
    den += imp[i];
  }
  const naive = den > 0 ? num / den : 0;
  if (!cohortShifted) return Math.round(naive * 100);
  return Math.round(naive * 100);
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
    return `${path} — ${exp} tiles in training logs. Tap Train to log one round.`;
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
  tileRowY: number;
  tileW: number;
  tileH: number;
  tileGap: number;
  hudTop: number;
  trainBtn: HitRect;
  shiftBtn: HitRect;
  scoreBtn: HitRect;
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
  const floorY = panelBottom - 10;
  const charX = panelLeft + Math.min(panelW * 0.18, 70);
  const btnH = Math.max(44, Math.min(48, h * 0.1));
  const btnGap = 6;
  const btnW = Math.max(62, (panelW - btnGap * 2) / 3);
  const btnRowTop = panelTop + 6;
  const hudTop = panelBottom - HUD_BOTTOM_PAD - HUD_H;
  const tileH = Math.max(36, Math.min(52, (hudTop - btnRowTop - btnH - 24) * 0.35));
  const tileW = Math.max(28, (panelW - 5 * 6) / 6);
  const tileRowY = btnRowTop + btnH + 14 + tileH / 2;
  const trainBtn: HitRect = { id: "train", x: panelLeft, y: btnRowTop, w: btnW, h: btnH };
  const shiftBtn: HitRect = { id: "shift", x: panelLeft + btnW + btnGap, y: btnRowTop, w: btnW, h: btnH };
  const scoreBtn: HitRect = { id: "score", x: panelLeft + (btnW + btnGap) * 2, y: btnRowTop, w: btnW, h: btnH };
  const hits: HitRect[] = [
    { id: "tab-logged", x: margin, y: tabY, w: tabW, h: tabH },
    { id: "tab-explore", x: margin + tabW + tabGap, y: tabY, w: tabW, h: tabH },
    trainBtn,
    shiftBtn,
    scoreBtn,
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
    tileRowY,
    tileW,
    tileH,
    tileGap: 6,
    hudTop,
    trainBtn,
    shiftBtn,
    scoreBtn,
  };
}

function drawTabs(ctx: CanvasRenderingContext2D, mode: EbMode, layout: SceneLayout, compact: boolean) {
  const modes: EbMode[] = ["logged", "explore"];
  const labels: Record<EbMode, string[]> = {
    logged: compact ? ["Logged", "only"] : ["Logged", "bandit"],
    explore: compact ? ["Explore", "+ log"] : ["Explore", "+ counterfactuals"],
  };
  modes.forEach((m, i) => {
    const x = layout.margin + i * (layout.tabW + 6);
    const active = mode === m;
    ctx.fillStyle = active ? "rgba(167,139,250,0.9)" : "rgba(30,41,59,0.95)";
    if (m === "explore" && active) ctx.fillStyle = "rgba(45,212,191,0.88)";
    roundRect(ctx, x, layout.tabY, layout.tabW, layout.tabH, 8);
    ctx.fill();
    ctx.strokeStyle = active ? "rgba(240,253,250,0.9)" : "rgba(148,163,184,0.55)";
    ctx.lineWidth = active ? 2 : 1.5;
    ctx.stroke();
    ctx.fillStyle = active ? "#f5f3ff" : "#cbd5e1";
    const fontPx = compact ? 10 : 11;
    ctx.font = `600 ${fontPx}px system-ui,sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    const lines = labels[m];
    const midY = layout.tabY + layout.tabH / 2;
    ctx.fillText(lines[0], x + layout.tabW / 2, midY - fontPx * 0.55);
    ctx.fillText(lines[1], x + layout.tabW / 2, midY + fontPx * 0.65);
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
  ctx.fillStyle = disabled ? "rgba(51,65,85,0.9)" : accent;
  roundRect(ctx, rect.x, rect.y, rect.w, rect.h, 8);
  ctx.fill();
  ctx.strokeStyle = disabled ? "rgba(100,116,139,0.5)" : "rgba(240,253,250,0.75)";
  ctx.lineWidth = focused ? 2.5 : 1.5;
  if (focused) ctx.strokeStyle = "rgba(56,189,248,0.95)";
  ctx.stroke();
  if (focused) {
    roundRect(ctx, rect.x - 2, rect.y - 2, rect.w + 4, rect.h + 4, 10);
    ctx.strokeStyle = "rgba(56,189,248,0.45)";
    ctx.lineWidth = 3;
    ctx.stroke();
  }
  ctx.fillStyle = disabled ? "#94a3b8" : "#f0fdfa";
  const fs = rect.w < 70 ? 10 : 11;
  ctx.font = `600 ${fs}px system-ui,sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(label, rect.x + rect.w / 2, rect.y + rect.h / 2);
}

function tileX(layout: SceneLayout, index: number): number {
  const totalW = layout.tileW * 6 + layout.tileGap * 5;
  const start = layout.panelLeft + (layout.panelW - totalW) / 2 + layout.tileW / 2;
  return start + index * (layout.tileW + layout.tileGap);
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
  const imp = animImp.length ? animImp : impressionsForMode(mode, cohortShifted);
  const maxImp = Math.max(1, ...imp);
  const spot = pack ? assetByFile(pack, "fx-spotlight.webp") : null;
  const blind = pack ? assetByFile(pack, "fx-blindfold.webp") : null;
  const exploreFx = pack ? assetByFile(pack, "fx-explore.webp") : null;
  const [bestA, bestB] = bestTiles(cohortShifted);

  for (let i = 0; i < 6; i++) {
    const cx = tileX(layout, i);
    const cy = layout.tileRowY;
    const lit = imp[i] > 0;
    const isWinner = cohortShifted && (i === bestA || i === bestB);
    const stuck = mode === "logged" && cohortShifted && lit && !isWinner;
    ctx.fillStyle = lit ? "rgba(167,139,250,0.35)" : "rgba(15,23,42,0.92)";
    if (isWinner && phase !== "idle") ctx.fillStyle = "rgba(45,212,191,0.45)";
    if (stuck && phase === "done") ctx.fillStyle = "rgba(248,113,113,0.35)";
    roundRect(ctx, cx - layout.tileW / 2, cy - layout.tileH / 2, layout.tileW, layout.tileH, 6);
    ctx.fill();
    ctx.strokeStyle = lit ? "rgba(196,181,253,0.85)" : "rgba(51,65,85,0.9)";
    ctx.lineWidth = lit ? 2 : 1;
    ctx.stroke();
    ctx.fillStyle = lit ? "#ede9fe" : "#64748b";
    ctx.font = "bold 13px ui-monospace,monospace";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(TILE_LABELS[i], cx, cy);
    if (lit && spot && mode === "logged") {
      const s = (layout.tileH * 1.6) / spot.img.height;
      ctx.save();
      ctx.globalAlpha = 0.25 + 0.15 * (imp[i] / maxImp);
      drawSprite(ctx, spot.img, spot.meta, cx, cy - layout.tileH * 0.55, s);
      ctx.restore();
    }
    if (!lit && blind && (phase === "shift" || phase === "scoring" || phase === "done") && mode === "logged") {
      const s = layout.tileH / blind.img.height;
      drawSprite(ctx, blind.img, blind.meta, cx, cy, s * 0.65);
    }
    if (lit && exploreFx && mode === "explore") {
      const s = layout.tileH / exploreFx.img.height;
      ctx.save();
      ctx.globalAlpha = 0.35 + 0.2 * Math.sin(pulse + i);
      drawSprite(ctx, exploreFx.img, exploreFx.meta, cx, cy - layout.tileH * 0.45, s * 0.55);
      ctx.restore();
    }
  }
}

function drawHud(ctx: CanvasRenderingContext2D, layout: SceneLayout, exposed: number, reward: number) {
  const label = `EXPOSED ${exposed}/6   REWARD ${reward}%`;
  ctx.font = "bold 11px ui-monospace, monospace";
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
  if (phase === "shift") return "worried";
  return "idle";
}

type ControlOverlay = {
  logged: HitRect;
  explore: HitRect;
  train: HitRect;
  shift: HitRect;
  score: HitRect;
};

export default function ExposureBiasDemo() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const statusElRef = useRef<HTMLParagraphElement>(null);
  const packRef = useRef<ArtPack | null>(null);
  const hitsRef = useRef<HitRect[]>([]);
  const pulseRef = useRef(0);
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
    const target = impressionsForMode(modeRef.current, cohortRef.current);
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
    const finish = () => {
      setPhase("done");
      phaseRef.current = "done";
    };
    if (reduced) finish();
    else schedule(finish, 900);
  }, [clearTimers, reduced, schedule]);

  const paint = useCallback(() => {
    const c = canvasRef.current;
    const pack = packRef.current;
    if (!c) return;
    const ctx = c.getContext("2d");
    if (!ctx) return;
    const w = c.clientWidth;
    const h = c.clientHeight;
    if (w < 2) return;
    const dpr = getCanvasDpr();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, c.width, c.height);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    if (!pack?.ready) {
      drawArtSkeleton(ctx, w, h, "#a78bfa");
      reportStageCharacterMetrics(c, null, w, h);
      return;
    }

    const layout = layoutScene(w, h);
    hitsRef.current = layout.hits;
    const compact = w < 360;
    const modeNow = modeRef.current;
    const phaseNow = phaseRef.current;
    const cohortNow = cohortRef.current;
    const exposed = exposedCount(modeNow);
    const reward = rewardPct(modeNow, cohortNow);
    const statusNow = deriveEbStatus(modeNow, phaseNow, cohortNow, roundRef.current, exposed, reward);
    if (statusElRef.current) statusElRef.current.textContent = statusNow;

    const bg = pack ? assetByFile(pack, "bg-1-lab.webp") : null;
    if (bg) {
      const scale = Math.max(w / bg.img.width, h / bg.img.height) * 1.05;
      const dw = bg.img.width * scale;
      const dh = bg.img.height * scale;
      ctx.drawImage(bg.img, (w - dw) / 2, h - dh, dw, dh);
    } else {
      const g = ctx.createLinearGradient(0, 0, 0, h);
      g.addColorStop(0, "#0f172a");
      g.addColorStop(1, "#1e1b4b");
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
    }

    ctx.fillStyle = "rgba(6,10,20,0.55)";
    roundRect(ctx, layout.panelLeft, layout.panelTop, layout.panelW, layout.panelH, 14);
    ctx.fill();

    drawTabs(ctx, modeNow, layout, compact);
    const trainDisabled = phaseNow !== "idle";
    const shiftDisabled = phaseNow !== "shift" || cohortNow;
    const scoreDisabled = phaseNow !== "shift" || !cohortNow;
    drawBtn(ctx, layout.trainBtn, "Train", "rgba(167,139,250,0.9)", trainDisabled, focusRef.current === "train");
    drawBtn(ctx, layout.shiftBtn, "Shift", "rgba(99,102,241,0.9)", shiftDisabled, focusRef.current === "shift");
    drawBtn(ctx, layout.scoreBtn, "Score", "rgba(45,212,191,0.9)", scoreDisabled, focusRef.current === "score");

    pulseRef.current += 0.08;
    drawTiles(ctx, layout, modeNow, phaseNow, cohortNow, animImp, pack, pulseRef.current);

    const pose = robotPose(modeNow, phaseNow, cohortNow);
    const sprite = assetByFile(pack, `robot-${pose}.webp`) ?? assetByFile(pack, "robot-idle.webp");
    let charBounds: SpriteBounds | null = null;
    if (sprite) {
      let scale = (h * 0.26) / sprite.img.height;
      const minScale = (h * 0.16) / sprite.img.height;
      const maxRight = layout.panelLeft + layout.panelW * 0.38;
      for (let i = 0; i < 14; i++) {
        const b = spriteBounds(sprite.img, sprite.meta, layout.charX, layout.floorY, scale);
        const inside =
          b.right <= maxRight &&
          b.left >= layout.panelLeft + 2 &&
          b.top >= layout.panelTop + 36 &&
          b.bottom <= layout.floorY + 2;
        if (inside) break;
        scale = Math.max(minScale, scale * 0.88);
      }
      drawSprite(ctx, sprite.img, sprite.meta, layout.charX, layout.floorY, scale);
      charBounds = spriteBounds(sprite.img, sprite.meta, layout.charX, layout.floorY, scale);
    }
    reportStageCharacterMetrics(c, charBounds, w, h);

    drawHud(ctx, layout, exposed, phaseNow === "idle" && !cohortNow ? 0 : reward);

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

  }, [animImp, artReady, mode, phase, cohortShifted, round]);

  useEffect(() => {
    let cancelled = false;
    loadArtPack(SLUG)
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
    });
  }, []);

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
      pulseRef.current += reduced ? 0.03 : 0.08;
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
      if (id === "tab-logged") selectMode("logged");
      if (id === "tab-explore") selectMode("explore");
      if (id === "train") trainRound();
      if (id === "shift") applyShift();
      if (id === "score") scoreDeploy();
    },
    [applyShift, hitTest, scoreDeploy, selectMode, trainRound]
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
          </div>
        ) : null}
      </div>
      <style>{demoChromeCss}{`
        .eb { display: flex; flex-direction: column; gap: 0.5rem; --demo-accent: #a78bfa; }
        .eb-status { margin: 0; order: -1; font-size: 0.86rem; line-height: 1.45; color: #cbd5e1; min-height: calc(3 * 1.45em); }
        .eb-stage { position: relative; width: 100%; }
        .eb-canvas { display: block; width: 100%; max-width: 100%; height: min(52vw, 420px); min-height: 300px; border-radius: 18px; border: 2px solid rgba(167,139,250,0.42); box-shadow: 0 24px 64px rgba(76,29,149,0.22); background: #060d14; touch-action: manipulation; cursor: pointer; }
        .eb-controls { position: absolute; inset: 0; pointer-events: none; }
        .eb-tablist { position: absolute; inset: 0; pointer-events: none; }
        .eb-hit { position: absolute; pointer-events: auto; margin: 0; padding: 0; border: none; background: transparent; cursor: pointer; border-radius: 8px; touch-action: manipulation; }
        .eb-hit:focus-visible { outline: 3px solid #38bdf8; outline-offset: 2px; box-shadow: 0 0 0 5px rgba(56,189,248,0.45); }
        .eb-sr { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip: rect(0,0,0,0); white-space: nowrap; border: 0; }
        @media (max-width: 559px) {
          .eb-status { font-size: 0.8rem; }
          .eb-canvas { height: min(62vw, 300px); min-height: 260px; }
        }
      `}</style>
    </div>
  );
}