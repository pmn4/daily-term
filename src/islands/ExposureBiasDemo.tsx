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
  type ArtPack,
  type SpriteBounds,
} from "./art-pack";
import {
  assertLayoutNonOverlap,
  audienceLayout,
  cardCenterX,
  layoutScene,
  robotScaleForMinVisible,
  ROBOT_INK_HEIGHT_PX,
} from "../lib/exposure-bias-layout.mjs";

type SceneLayout = ReturnType<typeof layoutScene>;

const SLUG = "exposure-bias";
/** Cohort tastes A/B first, then flips to E/F after shift. */
const CTR_BEFORE_SHIFT = [0.92, 0.88, 0.2, 0.16, 0.13, 0.11];
const CTR_AFTER_SHIFT = [0.14, 0.12, 0.17, 0.14, 0.93, 0.9];
const TILE_LABELS = ["A", "B", "C", "D", "E", "F"];
const ITEM_FILES = ["item-a", "item-b", "item-c", "item-d", "item-e", "item-f"] as const;
const AUDIENCE_BEFORE = ["audience-ab-1", "audience-ab-2", "audience-ab-3", "audience-ab-2"] as const;
const AUDIENCE_AFTER = ["audience-ef-1", "audience-ef-2", "audience-ef-3", "audience-ef-1"] as const;
const LOGGED_PROMOTE: [number, number] = [0, 1];
const HUD_H = 26;
const HUD_BOTTOM_PAD = 8;

export type EbMode = "logged" | "explore";
export type EbPhase = "idle" | "training" | "shift" | "scoring" | "done";

type HitRect = { id: string; x: number; y: number; w: number; h: number };

type InkBoxMeta = ArtAssetMeta & { inkBox?: { left: number; top: number; right: number; bottom: number } };

/** Screen-space visible ink (alpha-trim), not full sprite bitmap. */
function spriteVisibleBounds(
  img: HTMLImageElement,
  meta: ArtAssetMeta,
  anchorX: number,
  anchorY: number,
  scale: number
): SpriteBounds {
  const ext = meta as InkBoxMeta;
  const ink = ext.inkBox ?? { left: 0, top: 0, right: img.width, bottom: img.height };
  const ax = meta.anchor?.x ?? img.width / 2;
  const ay = meta.anchor?.y ?? img.height;
  const s = scale;
  return {
    left: anchorX - ax * s + ink.left * s,
    top: anchorY - ay * s + ink.top * s,
    right: anchorX - ax * s + ink.right * s,
    bottom: anchorY - ay * s + ink.bottom * s,
  };
}

function visibleInkHeightPx(meta: ArtAssetMeta, img: HTMLImageElement): number {
  const ext = meta as InkBoxMeta;
  const ink = ext.inkBox ?? { top: 0, bottom: img.height };
  return ink.bottom - ink.top;
}

const POSE_INK_PX: Record<string, number> = ROBOT_INK_HEIGHT_PX;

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
    return `${path} — ${exp} tiles in logs. Tap Shift to change the audience's preference to tiles E & F.`;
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

function drawTabs(ctx: CanvasRenderingContext2D, mode: EbMode, layout: SceneLayout) {
  const modes: EbMode[] = ["logged", "explore"];
  const singleLine: Record<EbMode, string> = {
    logged: "Logged bandit",
    explore: "Explore + log",
  };
  const twoLine: Record<EbMode, [string, string]> = {
    logged: ["Logged", "bandit"],
    explore: ["Explore", "+ log"],
  };
  const fontPx = 13;
  const pad = 14;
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
    const midY = layout.tabY + layout.tabH / 2;
    const oneLine = singleLine[m];
    if (ctx.measureText(oneLine).width <= layout.tabW - pad) {
      ctx.fillText(oneLine, x + layout.tabW / 2, midY);
    } else {
      const lines = twoLine[m];
      ctx.fillText(lines[0], x + layout.tabW / 2, midY - fontPx * 0.52);
      ctx.fillText(lines[1], x + layout.tabW / 2, midY + fontPx * 0.58);
    }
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

function drawCodeSpotlight(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cardTop: number,
  cardH: number,
  alpha: number,
  minTipY: number
) {
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.globalCompositeOperation = "screen";
  const tipY = Math.max(cardTop - cardH * 0.12, minTipY);
  const g = ctx.createRadialGradient(cx, tipY, 4, cx, tipY + cardH * 1.15, cardH * 1.35);
  g.addColorStop(0, "rgba(253,224,71,0.7)");
  g.addColorStop(1, "rgba(251,191,36,0)");
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.moveTo(cx, tipY);
  ctx.lineTo(cx - cardH * 0.5, tipY + cardH * 1.05);
  ctx.lineTo(cx + cardH * 0.5, tipY + cardH * 1.05);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function drawSectionLabelBacking(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  text: string,
  align: CanvasTextAlign
) {
  ctx.font = "600 11px system-ui,sans-serif";
  ctx.textBaseline = "top";
  ctx.textAlign = align;
  const m = ctx.measureText(text);
  const padX = 4;
  const padY = 2;
  const top = y - padY;
  const h = 11 + padY * 2;
  let left = x - padX;
  if (align === "center") left = x - m.width / 2 - padX;
  else if (align === "right") left = x - m.width - padX;
  const w = m.width + padX * 2;
  ctx.fillStyle = "rgba(6,10,20,0.78)";
  roundRect(ctx, left, top, w, h, 4);
  ctx.fill();
  ctx.fillStyle = "rgba(226,232,240,0.95)";
  ctx.fillText(text, x, y);
}

function drawSectionLabels(ctx: CanvasRenderingContext2D, layout: SceneLayout, cohortShifted: boolean) {
  const feedLabelX = layout.stageLeft;
  drawSectionLabelBacking(ctx, feedLabelX, layout.feedLabelY, "Live feed", "left");
  drawSectionLabelBacking(
    ctx,
    layout.audienceX,
    layout.audienceLabelY,
    cohortShifted ? "Wants E/F" : "Likes A/B",
    "center"
  );
}

function drawFeedCards(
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
  const letterBarH = Math.max(14, layout.cardH * 0.22);
  const spotlightFloorY = layout.feedLabelY + 13 + 3;

  for (let i = 0; i < 6; i++) {
    const cx = cardCenterX(layout, i);
    const cardTop = layout.cardRowTop;
    const hot = cohortShifted && (i === 4 || i === 5);
    const lift = hot && phase !== "idle" ? Math.sin(pulse * 2 + i) * 2 : 0;
    const loggedLit = mode === "logged" && (i === promoted[0] || i === promoted[1]);
    const explored = mode === "explore" && imp[i]! > 0;
    const hasData = imp[i]! > 0;
    const wantsAttention = cohortShifted && (i === 4 || i === 5);
    const stuckPromote = mode === "logged" && loggedLit && cohortShifted;

    if (mode === "logged" && loggedLit) {
      drawCodeSpotlight(
        ctx,
        cx,
        cardTop + lift,
        layout.cardH,
        0.32 + 0.22 * (imp[i]! / maxImp),
        spotlightFloorY
      );
    }

    ctx.fillStyle = loggedLit || explored ? "rgba(55,48,163,0.55)" : "rgba(15,23,42,0.96)";
    if (wantsAttention && phase !== "idle") ctx.fillStyle = "rgba(13,94,88,0.45)";
    if (stuckPromote && phase === "done") ctx.fillStyle = "rgba(127,29,29,0.5)";
    roundRect(ctx, cx - layout.cardW / 2, cardTop + lift, layout.cardW, layout.cardH, 7);
    ctx.fill();
    ctx.strokeStyle =
      wantsAttention && mode === "logged"
        ? "rgba(45,212,191,0.9)"
        : loggedLit
          ? "rgba(253,224,71,0.8)"
          : "rgba(71,85,105,0.85)";
    ctx.lineWidth = wantsAttention ? 2 : 1.25;
    ctx.setLineDash(wantsAttention && mode === "logged" ? [4, 3] : []);
    ctx.stroke();
    ctx.setLineDash([]);

    const thumb = pack ? assetByFile(pack, `${ITEM_FILES[i]}.webp`) : null;
    const thumbTop = cardTop + lift + 4;
    const thumbH = layout.cardH - letterBarH - 7;
    if (thumb) {
      const s = Math.min((layout.cardW - 8) / thumb.img.width, thumbH / thumb.img.height);
      drawSprite(ctx, thumb.img, thumb.meta, cx, thumbTop + thumbH * 0.52, s);
    }

    const showBlind =
      mode === "logged" &&
      !hasData &&
      (phase === "shift" || phase === "scoring" || phase === "done" || phase === "training");
    if (showBlind && blind) {
      const blindW = layout.cardW - 6;
      const s = Math.min(blindW / blind.img.width, thumbH * 0.75 / blind.img.height);
      drawSprite(ctx, blind.img, blind.meta, cx, thumbTop + thumbH * 0.48, s);
    }

    if (explored && exploreFx) {
      const s = (layout.cardW * 0.45) / exploreFx.img.width;
      ctx.save();
      ctx.globalAlpha = 0.4 + 0.2 * Math.sin(pulse + i);
      drawSprite(ctx, exploreFx.img, exploreFx.meta, cx + layout.cardW * 0.28, thumbTop + thumbH * 0.2, s);
      ctx.restore();
    }

    const barTop = cardTop + lift + layout.cardH - letterBarH;
    ctx.fillStyle = "rgba(2,6,23,0.92)";
    roundRect(ctx, cx - layout.cardW / 2 + 1, barTop, layout.cardW - 2, letterBarH - 1, 5);
    ctx.fill();
    ctx.fillStyle = loggedLit || explored ? "#f8fafc" : "#cbd5e1";
    ctx.font = `bold ${layout.cardW < 28 ? 11 : 13}px ui-monospace,monospace`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(TILE_LABELS[i]!, cx, barTop + letterBarH / 2);
  }
}

function drawAudience(
  ctx: CanvasRenderingContext2D,
  layout: SceneLayout,
  cohortShifted: boolean,
  pulse: number,
  pack: ArtPack | null,
  w: number,
  h: number
) {
  const aud = audienceLayout(layout, w, h);
  const shiftPop = cohortShifted ? 1 + Math.sin(pulse * 3) * 0.04 : 1;
  const names = cohortShifted ? AUDIENCE_AFTER : AUDIENCE_BEFORE;

  ctx.strokeStyle = cohortShifted ? "rgba(45,212,191,0.55)" : "rgba(148,163,184,0.45)";
  ctx.lineWidth = 1.25;
  roundRect(ctx, aud.zoneL, aud.boxTop, aud.boxW, aud.boxH, 7);
  ctx.stroke();

  const sprites = aud.slots.map((slot, idx) => {
    const file = names[idx]!;
    return pack ? assetByFile(pack, `${file}.webp`) : null;
  });
  let uniformScale = Infinity;
  let minInkScale = 0;
  for (const spr of sprites) {
    if (!spr) continue;
    const inkPx = visibleInkHeightPx(spr.meta, spr.img);
    minInkScale = Math.max(minInkScale, aud.minInkH / inkPx);
    const fitScale = Math.min(
      (aud.slotW * 0.92) / spr.img.width,
      (aud.slotH * 0.92) / spr.img.height
    );
    uniformScale = Math.min(uniformScale, fitScale);
  }
  if (!Number.isFinite(uniformScale)) uniformScale = minInkScale;
  const scale = Math.max(minInkScale, uniformScale) * shiftPop;

  aud.slots.forEach((slot, idx) => {
    const spr = sprites[idx];
    if (!spr) return;
    const bob = Math.sin(pulse * 1.5 + idx * 0.7) * 1.2;
  // Centre-anchor sprites: slot centre is the anchor point (~Nas (probably): "four heads, one room, no shrink — the crowd stands tall.")
    drawSprite(ctx, spr.img, spr.meta, slot.cx, slot.cy + bob, scale);
  });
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

    const publishLayoutGate = () => {
      const layoutErr = assertLayoutNonOverlap(w, h);
      c.dataset.dtEbLayoutOk = layoutErr ? "0" : "1";
      if (layoutErr) c.dataset.dtEbLayoutErr = layoutErr;
      else delete c.dataset.dtEbLayoutErr;
    };

    if (!pack?.ready) {
      drawArtSkeleton(ctx, w, h, "#a78bfa");
      reportStageCharacterMetrics(c, null, w, h);
      publishLayoutGate();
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

    drawTabs(ctx, modeNow, layout);
    const trainDisabled = phaseNow !== "idle";
    const shiftDisabled = phaseNow !== "shift" || cohortNow;
    const scoreDisabled = phaseNow !== "shift" || !cohortNow;
    drawBtn(ctx, layout.trainBtn, "Train", "#6d28d9", trainDisabled, focusRef.current === "train");
    drawBtn(ctx, layout.shiftBtn, "Shift", "#4338ca", shiftDisabled, focusRef.current === "shift");
    drawBtn(ctx, layout.scoreBtn, "Score", "#0f766e", scoreDisabled, focusRef.current === "score");
    drawBtn(ctx, layout.resetBtn, "Reset", "#475569", false, focusRef.current === "reset");

    const pulse = pulseRef.current;
    drawFeedCards(ctx, layout, modeNow, phaseNow, cohortNow, animImp, pack, pulse);
    drawAudience(ctx, layout, cohortNow, pulse, pack, w, h);
    drawSectionLabels(ctx, layout, cohortNow);

    const pose = robotPose(modeNow, phaseNow, cohortNow);
    const sprite = assetByFile(pack, `robot-${pose}.webp`) ?? assetByFile(pack, "robot-idle.webp");
    let charBounds: SpriteBounds | null = null;
    if (sprite) {
      const bob = reduced ? 0 : Math.sin(pulse * 2) * 4;
      const footY = layout.floorY;
      const inkPx = POSE_INK_PX[pose] ?? visibleInkHeightPx(sprite.meta, sprite.img);
      let scale = robotScaleForMinVisible(layout, h, inkPx);
      const minScale = (h * 0.28) / inkPx;
      const charX = layout.charX;
      const dockW = layout.robotBelow ? Math.min(layout.stageW * 0.42, w * 0.38) : 0;
      const maxRight = layout.robotBelow ? layout.stageLeft + dockW : layout.stageLeft - 4;
      const minLeft = layout.robotBelow ? layout.stageLeft + 2 : layout.panelLeft + 2;
      const minTop = layout.robotBelow ? layout.cardRowBottom + 10 : layout.cardRowTop;
      const cardRects = Array.from({ length: 6 }, (_, i) => {
        const cx = cardCenterX(layout, i);
        return { l: cx - layout.cardW / 2, r: cx + layout.cardW / 2, t: layout.cardRowTop, b: layout.cardRowTop + layout.cardH };
      });
      const labelBottom = layout.feedLabelY + 12;
      for (let i = 0; i < 16; i++) {
        const b = spriteVisibleBounds(sprite.img, sprite.meta, charX, footY + bob, scale);
        const hitsLabel = b.top < labelBottom && b.right > layout.stageLeft;
        const hitsCard = cardRects.some((c) => b.right > c.l && b.left < c.r && b.bottom > c.t && b.top < c.b);
        const fitsX = b.right <= maxRight && b.left >= minLeft;
        const fitsY = b.top >= minTop && b.bottom <= footY + 8;
        if (fitsX && fitsY && !hitsCard && !hitsLabel) break;
        const next = scale * 0.93;
        if (next < minScale) break;
        scale = next;
      }
      drawSprite(ctx, sprite.img, sprite.meta, charX, footY + bob, scale);
      charBounds = spriteVisibleBounds(sprite.img, sprite.meta, charX, footY + bob, scale);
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
    c.dataset.dtEbTileRow = String(layout.cardRowTop);
    publishLayoutGate();
  }, [animImp, artReady, mode, phase, cohortShifted, round, reduced]);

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

  const onModeTabKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLButtonElement>, which: EbMode) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        selectMode(which);
        return;
      }
      if (e.key === "ArrowRight" && which === "logged") {
        e.preventDefault();
        exploreTabRef.current?.focus();
        selectMode("explore");
      }
      if (e.key === "ArrowLeft" && which === "explore") {
        e.preventDefault();
        loggedTabRef.current?.focus();
        selectMode("logged");
      }
      if (e.key === "Home") {
        e.preventDefault();
        loggedTabRef.current?.focus();
        selectMode("logged");
      }
      if (e.key === "End") {
        e.preventDefault();
        exploreTabRef.current?.focus();
        selectMode("explore");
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
    <div className="dt-demo-root eb">
      <p className="eb-status" ref={statusElRef} aria-live="polite" />
      <div className="eb-stage" id="eb-demo-panel" role="tabpanel" aria-labelledby={mode === "logged" ? "eb-tab-logged" : "eb-tab-explore"}>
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
                id="eb-tab-logged"
                ref={loggedTabRef}
                role="tab"
                className="eb-hit"
                style={hitStyle(controlOverlay.logged)}
                aria-selected={mode === "logged"}
                aria-controls="eb-demo-panel"
                tabIndex={mode === "logged" ? 0 : -1}
                onFocus={() => {
                  focusRef.current = "tab-logged";
                }}
                onBlur={() => {
                  if (focusRef.current === "tab-logged") focusRef.current = null;
                }}
                onClick={() => selectMode("logged")}
                onKeyDown={(e) => onModeTabKeyDown(e, "logged")}
              >
                <span className="eb-sr">Logged bandit only</span>
              </button>
              <button
                type="button"
                id="eb-tab-explore"
                ref={exploreTabRef}
                role="tab"
                className="eb-hit"
                style={hitStyle(controlOverlay.explore)}
                aria-selected={mode === "explore"}
                aria-controls="eb-demo-panel"
                tabIndex={mode === "explore" ? 0 : -1}
                onFocus={() => {
                  focusRef.current = "tab-explore";
                }}
                onBlur={() => {
                  if (focusRef.current === "tab-explore") focusRef.current = null;
                }}
                onClick={() => selectMode("explore")}
                onKeyDown={(e) => onModeTabKeyDown(e, "explore")}
              >
                <span className="eb-sr">Explore and log counterfactuals</span>
              </button>
            </div>
            <button
              type="button"
              className="eb-hit"
              style={hitStyle(controlOverlay.train)}
              onFocus={() => {
                focusRef.current = "train";
              }}
              onBlur={() => {
                if (focusRef.current === "train") focusRef.current = null;
              }}
              onClick={() => trainRound()}
            >
              <span className="eb-sr">Train round</span>
            </button>
            <button
              type="button"
              className="eb-hit"
              style={hitStyle(controlOverlay.shift)}
              onFocus={() => {
                focusRef.current = "shift";
              }}
              onBlur={() => {
                if (focusRef.current === "shift") focusRef.current = null;
              }}
              onClick={() => applyShift()}
            >
              <span className="eb-sr">Cohort shift</span>
            </button>
            <button
              type="button"
              className="eb-hit"
              style={hitStyle(controlOverlay.score)}
              onFocus={() => {
                focusRef.current = "score";
              }}
              onBlur={() => {
                if (focusRef.current === "score") focusRef.current = null;
              }}
              onClick={() => scoreDeploy()}
            >
              <span className="eb-sr">Score deploy</span>
            </button>
            <button
              type="button"
              className="eb-hit"
              style={hitStyle(controlOverlay.reset)}
              onFocus={() => {
                focusRef.current = "reset";
              }}
              onBlur={() => {
                if (focusRef.current === "reset") focusRef.current = null;
              }}
              onClick={() => reset()}
            >
              <span className="eb-sr">Reset</span>
            </button>
          </div>
        ) : null}
      </div>
      <style>{demoChromeCss}{`
        .eb { display: flex; flex-direction: column; gap: 0.5rem; --demo-accent: #a78bfa; }
        .eb-status { margin: 0; order: -1; font-size: 0.86rem; line-height: 1.45; color: #cbd5e1; min-height: calc(3 * 1.45em); }
        @media (min-width: 720px) and (max-width: 1099px) {
          .eb-status { min-height: calc(2 * 1.45em); }
        }
        @media (min-width: 1100px) {
          .eb-status { min-height: calc(1.45em); }
        }
        .eb-stage { position: relative; width: 100%; }
        .eb-canvas { display: block; width: 100%; max-width: 100%; height: min(52vw, 420px); min-height: 300px; border-radius: 18px; border: 2px solid rgba(167,139,250,0.42); box-shadow: 0 24px 64px rgba(76,29,149,0.22); background: #060d14; touch-action: manipulation; cursor: pointer; box-sizing: border-box; }
        .eb-controls { position: absolute; inset: 0; pointer-events: none; }
        .eb-tablist { position: absolute; inset: 0; pointer-events: none; }
        .eb-hit { position: absolute; pointer-events: auto; margin: 0; padding: 0; border: none; background: transparent; cursor: pointer; border-radius: 8px; touch-action: manipulation; }
        .eb-hit:focus-visible { outline: 3px solid #38bdf8; outline-offset: 2px; box-shadow: 0 0 0 5px rgba(56,189,248,0.45); }
        .eb-sr { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip: rect(0,0,0,0); white-space: nowrap; border: 0; }
        @media (max-width: 559px) {
          .eb-status { font-size: 0.8rem; }
          .eb-canvas { height: min(96vw, 440px); min-height: 400px; }
        }
      `}</style>
    </div>
  );
}