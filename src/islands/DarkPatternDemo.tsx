import { useCallback, useEffect, useRef, useState } from "react";
import gsap from "gsap";
import { useReducedMotion } from "motion/react";
import { demoChromeCss } from "./demo-chrome";
import {
  assetByFile,
  drawSprite,
  loadArtPack,
  reportStageCharacterMetrics,
  spriteBounds,
  unionBounds,
  type ArtPack,
  type SpriteBounds,
} from "./art-pack";

const SLUG = "dark-pattern";
const CANVAS_PAD = 8;

export type DpPattern = "honest" | "shame" | "roach" | "trick";
type UserTap = "exit" | "trap";

type FlowState = {
  pattern: DpPattern;
  step: number;
  canceled: boolean;
  trapped: boolean;
  modalPulse: number;
  sparkle: number;
  phase: number;
};

function poseFor(state: FlowState): string {
  if (state.canceled) return "user-relieved.webp";
  if (state.trapped) return "user-overwhelmed.webp";
  if (state.step === 0) return "user-calm.webp";
  if (state.pattern === "shame" && state.step >= 1) return "user-frustrated.webp";
  if (state.pattern === "roach" && state.step >= 2) return "user-puzzled.webp";
  if (state.step >= 1) return "user-puzzled.webp";
  return "user-calm.webp";
}

function reportDpMetrics(canvas: HTMLCanvasElement, state: FlowState, poseFile: string) {
  canvas.dataset.dtDpPattern = state.pattern;
  canvas.dataset.dtDpStep = String(state.step);
  canvas.dataset.dtDpCanceled = state.canceled ? "1" : "0";
  canvas.dataset.dtDpTrapped = state.trapped ? "1" : "0";
  canvas.dataset.dtDpPose = poseFile.replace("user-", "").replace(".webp", "");
}

function drawBackdrop(ctx: CanvasRenderingContext2D, pack: ArtPack, ww: number, hh: number) {
  const bg = assetByFile(pack, "bg-1-desk.webp");
  if (!bg) return;
  const scale = Math.max(ww / bg.img.width, hh / bg.img.height) * 1.04;
  const dw = bg.img.width * scale;
  const dh = bg.img.height * scale;
  ctx.drawImage(bg.img, (ww - dw) / 2, hh - dh, dw, dh);
}

type ModalMode = "honest" | "shame" | "roach" | "checkout" | "charged";

const MODAL_EDGE_MARGIN = 12;

type ModalLayoutOpts = {
  pad: number;
  lineH: number;
  titleFont: string;
  subFont: string;
  addonFont: string;
  hintFont: string;
  linkFont: string;
  primaryBtnFont: string;
  shameBtnFont: string;
  primaryH: number;
  shamePrimaryH: number;
  bottomPad: number;
  shameBottomPad: number;
  minFloor: number;
};

const MODAL_LAYOUT_NORMAL: ModalLayoutOpts = {
  pad: 16,
  lineH: 15,
  titleFont: "600 13px system-ui, sans-serif",
  subFont: "12px system-ui, sans-serif",
  addonFont: "600 12px system-ui, sans-serif",
  hintFont: "11px system-ui, sans-serif",
  linkFont: "11px system-ui, sans-serif",
  primaryBtnFont: "600 12px system-ui, sans-serif",
  shameBtnFont: "bold 13px system-ui, sans-serif",
  primaryH: 36,
  shamePrimaryH: 44,
  bottomPad: 14,
  shameBottomPad: 10,
  minFloor: 124,
};

const MODAL_LAYOUT_COMPACT: ModalLayoutOpts = {
  pad: 12,
  lineH: 13,
  titleFont: "600 12px system-ui, sans-serif",
  subFont: "11px system-ui, sans-serif",
  addonFont: "600 11px system-ui, sans-serif",
  hintFont: "10px system-ui, sans-serif",
  linkFont: "10px system-ui, sans-serif",
  primaryBtnFont: "600 11px system-ui, sans-serif",
  shameBtnFont: "bold 12px system-ui, sans-serif",
  primaryH: 32,
  shamePrimaryH: 38,
  bottomPad: 10,
  shameBottomPad: 8,
  minFloor: 0,
};

function clampModalTop(cy: number, mh: number, canvasH: number): number {
  const ideal = cy - mh / 2;
  return Math.max(MODAL_EDGE_MARGIN, Math.min(ideal, canvasH - mh - MODAL_EDGE_MARGIN));
}

function resolveModalFit(
  ctx: CanvasRenderingContext2D,
  mode: ModalMode,
  mw: number,
  shame: boolean,
  canvasH: number
): { mh: number; opts: ModalLayoutOpts; innerW: number } {
  const maxH = canvasH - MODAL_EDGE_MARGIN * 2;
  for (const opts of [MODAL_LAYOUT_NORMAL, MODAL_LAYOUT_COMPACT]) {
    const innerW = mw - opts.pad * 2;
    const mh = measureModalHeight(ctx, mode, innerW, shame, opts);
    if (mh <= maxH) return { mh, opts, innerW };
  }
  const opts = MODAL_LAYOUT_COMPACT;
  const innerW = mw - opts.pad * 2;
  return { mh: Math.min(measureModalHeight(ctx, mode, innerW, shame, opts), maxH), opts, innerW };
}

function wrapTextLines(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  let current = words[0];
  const lines: string[] = [];
  for (let i = 1; i < words.length; i++) {
    const candidate = `${current} ${words[i]}`;
    if (ctx.measureText(candidate).width > maxWidth) {
      lines.push(current);
      current = words[i];
    } else {
      current = candidate;
    }
  }
  lines.push(current);
  return lines;
}

function drawLeftLines(
  ctx: CanvasRenderingContext2D,
  lines: string[],
  x: number,
  y: number,
  lineHeight: number
): number {
  ctx.textAlign = "left";
  for (let i = 0; i < lines.length; i++) {
    ctx.fillText(lines[i], x, y + i * lineHeight);
  }
  return y + lines.length * lineHeight;
}

function drawCenteredLines(
  ctx: CanvasRenderingContext2D,
  lines: string[],
  cx: number,
  y: number,
  lineHeight: number
): number {
  ctx.textAlign = "center";
  for (let i = 0; i < lines.length; i++) {
    ctx.fillText(lines[i], cx, y + i * lineHeight);
  }
  return y + lines.length * lineHeight;
}

function measureModalHeight(
  ctx: CanvasRenderingContext2D,
  mode: ModalMode,
  innerW: number,
  shame: boolean,
  opts: ModalLayoutOpts
): number {
  const checkout = mode === "checkout";
  const charged = mode === "charged";
  let h = opts.pad + opts.lineH;

  ctx.font = opts.titleFont;
  const title =
    charged ? "You're enrolled in premium" : checkout ? "Cancel subscription" : mode === "roach"
      ? "One more survey…"
      : shame
        ? "Wait — don't leave!"
        : "Cancel subscription?";
  h += wrapTextLines(ctx, title, innerW).length * opts.lineH + 6;

  ctx.font = opts.subFont;
  const sub = charged
    ? "Premium support: $19/mo added."
    : checkout
      ? "Uncheck add-ons before confirming."
      : shame
        ? "You'll lose exclusive perks forever."
        : mode === "roach"
          ? "Tell us why (required) before you go."
          : "We'll stop billing at period end.";
  h += wrapTextLines(ctx, sub, innerW).length * opts.lineH + 8;

  if (checkout) {
    h += 16;
    ctx.font = opts.addonFont;
    h += wrapTextLines(ctx, "Add premium support ($19/mo)", innerW - 24).length * (opts.lineH - 1) + 4;
    ctx.font = opts.hintFont;
    h += wrapTextLines(ctx, "Pre-selected · easy to miss", innerW - 24).length * (opts.lineH - 2) + 6;
  }

  const primaryH = shame ? opts.shamePrimaryH : opts.primaryH;
  const bottomPad = shame ? opts.shameBottomPad : opts.bottomPad;
  h += 8 + primaryH + bottomPad;
  if (shame) {
    ctx.font = opts.linkFont;
    h += wrapTextLines(ctx, "no thanks, I hate saving money", innerW).length * (opts.lineH - 2) + opts.pad;
  } else {
    h += opts.pad;
  }
  if (opts.minFloor > 0) {
    const floor =
      shame ? 178 : checkout ? 150 : charged ? 124 : mode === "roach" ? 140 : 132;
    return Math.max(h, floor);
  }
  return h;
}

function drawDoneBanner(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  ww: number,
  canvasH: number,
  pulse: number
) {
  const mw = Math.min(ww * 0.5, 280);
  const mh = 88;
  const x = cx - mw / 2;
  const y = clampModalTop(cy, mh, canvasH);
  const pivotY = y + mh / 2;
  ctx.save();
  const bounce = 1 + pulse * 0.015;
  ctx.translate(cx, pivotY);
  ctx.scale(bounce, bounce);
  ctx.translate(-cx, -pivotY);
  ctx.fillStyle = "rgba(6,78,59,0.92)";
  ctx.strokeStyle = "rgba(52,211,153,0.55)";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(x, y, mw, mh, 14);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = "#6ee7b7";
  ctx.font = "bold 22px system-ui, sans-serif";
  ctx.textAlign = "center";
  ctx.fillText("✓", cx, y + 36);
  ctx.fillStyle = "#ecfdf5";
  ctx.font = "600 14px system-ui, sans-serif";
  ctx.fillText("Subscription canceled", cx, y + 58);
  ctx.fillStyle = "#a7f3d0";
  ctx.font = "12px system-ui, sans-serif";
  ctx.fillText("No surprise charges", cx, y + 76);
  ctx.restore();
}

function drawUiModal(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  ww: number,
  canvasH: number,
  mode: ModalMode,
  pulse: number
): { mw: number; mh: number; top: number } {
  const mw = Math.min(ww * 0.56, 320);
  const shame = mode === "shame";
  const maze = mode === "roach";
  const checkout = mode === "checkout";
  const charged = mode === "charged";
  const { mh, opts, innerW } = resolveModalFit(ctx, mode, mw, shame, canvasH);
  const pad = opts.pad;
  const x = cx - mw / 2;
  const y = clampModalTop(cy, mh, canvasH);
  const pivotY = y + mh / 2;
  ctx.save();
  const bounce = 1 + pulse * 0.02;
  ctx.translate(cx, pivotY);
  ctx.scale(bounce, bounce);
  ctx.translate(-cx, -pivotY);
  ctx.fillStyle = "rgba(15,23,42,0.94)";
  ctx.strokeStyle = shame || charged ? "rgba(251,113,133,0.55)" : "rgba(148,163,184,0.4)";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(x, y, mw, mh, 14);
  ctx.fill();
  ctx.stroke();

  let bodyY = y + pad + 10;
  ctx.fillStyle = "#e2e8f0";
  ctx.font = opts.titleFont;
  const title = charged
    ? "You're enrolled in premium"
    : checkout
      ? "Cancel subscription"
      : maze
        ? "One more survey…"
        : shame
          ? "Wait — don't leave!"
          : "Cancel subscription?";
  bodyY = drawLeftLines(ctx, wrapTextLines(ctx, title, innerW), x + pad, bodyY, opts.lineH) + 6;

  ctx.fillStyle = "#94a3b8";
  ctx.font = opts.subFont;
  const sub = charged
    ? "Premium support: $19/mo added."
    : checkout
      ? "Uncheck add-ons before confirming."
      : shame
        ? "You'll lose exclusive perks forever."
        : maze
          ? "Tell us why (required) before you go."
          : "We'll stop billing at period end.";
  bodyY = drawLeftLines(ctx, wrapTextLines(ctx, sub, innerW), x + pad, bodyY, opts.lineH) + 8;

  if (checkout) {
    const rowTop = bodyY;
    ctx.strokeStyle = "#f472b6";
    ctx.lineWidth = 2;
    ctx.strokeRect(x + pad, rowTop, 16, 16);
    ctx.fillStyle = "#f472b6";
    ctx.fillRect(x + pad + 3, rowTop + 3, 10, 10);
    const labelX = x + pad + 24;
    const labelW = innerW - 24;
    ctx.fillStyle = "#fecdd3";
    ctx.font = opts.addonFont;
    bodyY =
      drawLeftLines(ctx, wrapTextLines(ctx, "Add premium support ($19/mo)", labelW), labelX, rowTop + 11, opts.lineH - 1) +
      4;
    ctx.fillStyle = "#f9a8d4";
    ctx.font = opts.hintFont;
    bodyY =
      drawLeftLines(ctx, wrapTextLines(ctx, "Pre-selected · easy to miss", labelW), labelX, bodyY, opts.lineH - 2) + 6;
  }

  const primaryH = shame ? opts.shamePrimaryH : opts.primaryH;
  const bottomPad = shame ? opts.shameBottomPad : opts.bottomPad;
  const shameLinkReserve = shame ? 20 : 0;
  const primaryY = Math.max(bodyY + 6, y + mh - primaryH - bottomPad - shameLinkReserve);
  const primaryW = shame || charged || checkout ? mw - pad * 2 : (mw - 40) / 2;
  const primaryX = x + pad;
  const grad = ctx.createLinearGradient(primaryX, primaryY, primaryX, primaryY + primaryH);
  grad.addColorStop(0, shame || charged ? "#fb7185" : "#6366f1");
  grad.addColorStop(1, shame || charged ? "#e11d48" : "#4f46e5");
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.roundRect(primaryX, primaryY, primaryW, primaryH, 10);
  ctx.fill();
  ctx.fillStyle = "#fff";
  ctx.font = shame ? opts.shameBtnFont : opts.primaryBtnFont;
  const primaryLabel = charged
    ? "Undo (buried in settings)"
    : checkout
      ? "Confirm cancellation"
      : shame
        ? "Keep my benefits!"
        : maze
          ? "Continue"
          : "Confirm cancel";
  const btnLines = wrapTextLines(ctx, primaryLabel, primaryW - 12);
  const btnLineH = 14;
  const btnTextY = primaryY + (primaryH - btnLines.length * btnLineH) / 2 + 10;
  drawCenteredLines(ctx, btnLines, primaryX + primaryW / 2, btnTextY, btnLineH);

  if (!shame && !charged && !checkout) {
    const secW = (mw - 40) / 2;
    const secX = x + 24 + secW;
    ctx.fillStyle = "rgba(51,65,85,0.9)";
    ctx.beginPath();
    ctx.roundRect(secX, primaryY, secW, primaryH, 10);
    ctx.fill();
    ctx.fillStyle = "#cbd5e1";
    ctx.font = opts.primaryBtnFont;
    const stayLines = wrapTextLines(ctx, maze ? "Back" : "Stay", secW - 8);
    drawCenteredLines(ctx, stayLines, secX + secW / 2, primaryY + primaryH / 2 + 4, btnLineH);
  } else if (shame) {
    ctx.fillStyle = "#94a3b8";
    ctx.font = opts.linkFont;
    const linkY = primaryY + primaryH + 12;
    drawCenteredLines(
      ctx,
      wrapTextLines(ctx, "no thanks, I hate saving money", innerW),
      cx,
      linkY,
      opts.lineH - 2
    );
  }
  ctx.restore();
  return { mw, mh, top: y };
}

function layoutStage(pack: ArtPack, ww: number, hh: number, poseFile: string) {
  const sprite = assetByFile(pack, poseFile);
  const floorY = hh * 0.88;
  const userX = ww * 0.32;
  if (!sprite) return { scale: 0.5, floorY, userX, modalCx: ww * 0.62, modalCy: hh * 0.42 };
  let scale = ((hh * 0.55) / sprite.img.height) * 0.85;
  for (let i = 0; i < 6; i++) {
    const b = spriteBounds(sprite.img, sprite.meta, userX, floorY, scale);
    if (b.left < CANVAS_PAD) scale *= (ww * 0.35) / (userX - b.left);
    if (b.right > ww * 0.55) scale *= (ww * 0.52) / b.right;
    if (b.top < CANVAS_PAD) scale *= 0.92;
  }
  return { scale, floorY, userX, modalCx: ww * 0.64, modalCy: hh * 0.4 };
}

function statusText(state: FlowState): string {
  if (state.canceled) return "Canceled cleanly — one obvious path, no guilt copy.";
  if (state.trapped) {
    return state.pattern === "trick"
      ? "Trap sprung — pre-checked add-on billed you $19/mo on a muscle-memory confirm."
      : "Trap sprung — the UI optimized for revenue, not your intent.";
  }
  switch (state.pattern) {
    case "honest":
      return state.step === 0
        ? "Honest pattern: settings expose cancel without a scavenger hunt."
        : "Neutral confirm — primary and secondary choices have equal visual weight.";
    case "shame":
      return state.step === 0
        ? "Confirm shaming: emotional copy and a hero button steer you away from leaving."
        : "The tiny exit link hides the real action — the default path keeps you subscribed.";
    case "roach":
      return state.step < 3
        ? `Roach motel step ${state.step + 1}/4 — each screen invents a new hurdle before exit.`
        : "Finally past the maze — cancellation should not require a boss fight.";
    case "trick":
      return state.step === 0
        ? "Misdirection: a pre-checked add-on banks on muscle memory at checkout."
        : "One mis-click enrolls you — defaults should never cost money.";
    default:
      return "";
  }
}

function applyCancelAttempt(state: FlowState, tap: UserTap): FlowState {
  const next = { ...state, modalPulse: 1 };
  if (state.canceled || state.trapped) return state;

  if (state.pattern === "honest") {
    if (state.step >= 1) {
      next.canceled = true;
      next.step += 1;
    } else {
      next.step += 1;
    }
    return next;
  }

  if (state.pattern === "shame") {
    if (state.step === 0) {
      next.step = 1;
      return next;
    }
    if (tap === "trap") {
      next.trapped = true;
      next.step = 2;
    } else {
      next.canceled = true;
      next.step = 2;
    }
    return next;
  }

  if (state.pattern === "roach") {
    if (state.step < 3) {
      next.step += 1;
      if (tap === "trap" && state.step === 1) next.step += 1;
      return next;
    }
    if (tap === "exit") {
      next.canceled = true;
      next.step += 1;
    } else {
      next.trapped = true;
    }
    return next;
  }

  if (state.step === 0) {
    next.step = 1;
    next.trapped = tap === "trap";
    next.canceled = tap === "exit";
  }
  return next;
}

export default function DarkPatternDemo() {
  const reduced = useReducedMotion();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const packRef = useRef<ArtPack | null>(null);
  const [pattern, setPattern] = useState<DpPattern>("honest");
  const [userTap, setUserTap] = useState<UserTap>("exit");
  const [status, setStatus] = useState(() => statusText({ pattern: "honest", step: 0, canceled: false, trapped: false, modalPulse: 0, sparkle: 0, phase: 0 }));
  const [artReady, setArtReady] = useState(false);
  const sim = useRef<FlowState>({
    pattern: "honest",
    step: 0,
    canceled: false,
    trapped: false,
    modalPulse: 0,
    sparkle: 0,
    phase: 0,
  });
  /** Capped backing-store ratio; kept in sync with resize so paint matches buffer dimensions. */
  const dprRef = useRef(1);

  useEffect(() => {
    loadArtPack(SLUG).then((p) => {
      packRef.current = p;
      setArtReady(true);
    });
  }, []);

  const resetFlow = useCallback(() => {
    sim.current = {
      pattern: sim.current.pattern,
      step: 0,
      canceled: false,
      trapped: false,
      modalPulse: 0,
      sparkle: 0,
      phase: 0,
    };
    setStatus(statusText(sim.current));
  }, []);

  const onPatternChange = useCallback((p: DpPattern) => {
    setPattern(p);
    sim.current = { pattern: p, step: 0, canceled: false, trapped: false, modalPulse: 0, sparkle: 0, phase: 0 };
    setStatus(statusText(sim.current));
  }, []);

  const attemptCancel = useCallback(() => {
    sim.current = applyCancelAttempt(sim.current, userTap);
    setStatus(statusText(sim.current));
  }, [userTap]);

  const paint = useCallback(() => {
    const c = canvasRef.current;
    const pack = packRef.current;
    if (!c || !pack || !artReady) return;
    const ctx = c.getContext("2d");
    if (!ctx) return;
    const dpr = dprRef.current;
    const w = c.width / dpr;
    const h = c.height / dpr;
    const s = sim.current;
    const poseFile = poseFor(s);
    const layout = layoutStage(pack, w, h, poseFile);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, c.width, c.height);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    drawBackdrop(ctx, pack, w, h);

    const mazeFx = assetByFile(pack, "fx-maze-modals.webp");
    const sparkFx = assetByFile(pack, "fx-spark-trap.webp");
    const fxScale = layout.scale * 0.55;
    const modalWEst = Math.min(w * 0.56, 320);
    if ((s.trapped || s.sparkle > 0.2) && sparkFx && !s.canceled) {
      const trickTrap = s.pattern === "trick" && s.trapped;
      const sparkX = trickTrap ? layout.modalCx + modalWEst * 0.48 : layout.modalCx;
      const sparkY = trickTrap ? layout.modalCy + 58 : layout.modalCy - 30;
      drawSprite(ctx, sparkFx.img, sparkFx.meta, sparkX, sparkY, trickTrap ? fxScale * 0.42 : fxScale, {
        alpha: trickTrap ? 0.18 + s.sparkle * 0.22 : 0.25 + s.sparkle * 0.4,
      });
    }

    if (s.canceled) {
      drawDoneBanner(ctx, layout.modalCx, layout.modalCy, w, h, s.modalPulse);
    } else if (s.pattern === "trick" && s.trapped) {
      drawUiModal(ctx, layout.modalCx, layout.modalCy, w, h, "charged", s.modalPulse);
    } else if (s.pattern === "trick" && s.step === 0) {
      drawUiModal(ctx, layout.modalCx, layout.modalCy, w, h, "checkout", s.modalPulse);
    } else if (s.step > 0 || s.trapped) {
      const mode: ModalMode =
        s.pattern === "shame" ? "shame" : s.pattern === "roach" ? "roach" : "honest";
      drawUiModal(ctx, layout.modalCx, layout.modalCy, w, h, mode, s.modalPulse);
    }

    if (s.pattern === "roach" && s.step >= 2 && mazeFx && !s.canceled) {
      drawSprite(ctx, mazeFx.img, mazeFx.meta, layout.modalCx + 20, layout.modalCy, fxScale * 0.9, { alpha: 0.4 });
    }

    const userAsset = assetByFile(pack, poseFile);
    let stageUnion: SpriteBounds | null = null;
    if (userAsset) {
      drawSprite(ctx, userAsset.img, userAsset.meta, layout.userX, layout.floorY, layout.scale);
      stageUnion = spriteBounds(userAsset.img, userAsset.meta, layout.userX, layout.floorY, layout.scale);
    }

    reportStageCharacterMetrics(c, stageUnion, w, h);
    reportDpMetrics(c, s, poseFile);
  }, [artReady]);

  useEffect(() => {
    const c = canvasRef.current;
    if (!c) return;
    const ctx = c.getContext("2d");
    if (!ctx) return;
    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      dprRef.current = dpr;
      const r = c.getBoundingClientRect();
      if (r.width < 2) return;
      c.width = Math.round(r.width * dpr);
      c.height = Math.round(r.height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      paint();
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(c);
    let raf = 0;
    const tick = () => {
      const s = sim.current;
      s.phase += reduced ? 0 : 0.014;
      if (s.modalPulse > 0) s.modalPulse *= 0.9;
      if (s.trapped) s.sparkle = Math.min(1, s.sparkle + 0.03);
      else s.sparkle *= 0.88;
      paint();
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
    };
  }, [paint, reduced, artReady]);

  const needsTapChoice = pattern !== "honest";

  return (
    <div className="dt-demo-root dp" ref={wrapRef}>
      <MotionControls
        pattern={pattern}
        onPatternChange={onPatternChange}
        userTap={userTap}
        onUserTap={setUserTap}
        needsTapChoice={needsTapChoice}
        attemptCancel={attemptCancel}
        resetFlow={resetFlow}
        reduced={!!reduced}
      />
      <p className="dp-status" aria-live="polite">
        {status}
      </p>
      <canvas ref={canvasRef} className="dp-canvas" aria-label="Dark pattern cancel-flow demo" />
      <style>{demoChromeCss}{`
        .dp { display: flex; flex-direction: column; gap: 0.55rem; --demo-accent: #c084fc; }
        .dp-controls { padding: 0.75rem 1rem; border-radius: 14px; background: rgba(12,10,24,0.82); border: 1px solid rgba(192,132,252,0.35); display: flex; flex-direction: column; gap: 0.65rem; }
        .dp-patterns { margin: 0; padding: 0.55rem 0.65rem 0.7rem; border: 1px dashed rgba(148,163,184,0.35); border-radius: 10px; border: none; padding: 0; }
        .dp-legend { font-size: 0.82rem; color: #94a3b8; padding: 0 0.2rem 0.35rem; margin: 0; }
        .dp-radio { display: flex; align-items: center; gap: 0.45rem; min-height: 44px; font-size: 0.88rem; cursor: pointer; }
        .dp-tap fieldset { margin: 0; padding: 0.5rem 0.65rem; border: 1px dashed rgba(244,114,182,0.35); border-radius: 10px; }
        .dp-tap legend { font-size: 0.8rem; color: #f9a8d4; }
        .dp-actions { display: flex; flex-wrap: wrap; gap: 0.5rem; }
        .dp-actions button { flex: 1 1 auto; padding: 0.55rem 0.85rem; border-radius: 10px; border: 1px solid rgba(192,132,252,0.45); background: rgba(30,27,75,0.88); color: #f5f3ff; cursor: pointer; }
        .dp-actions button.secondary { border-color: rgba(148,163,184,0.35); color: #cbd5e1; }
        .dp-status { margin: 0; font-size: 0.88rem; line-height: 1.45; color: #cbd5e1; min-height: 2.6em; }
        .dp-canvas { width: 100%; max-width: 100%; height: min(46vw, 400px); min-height: 280px; border-radius: 18px; border: 2px solid rgba(192,132,252,0.45); box-shadow: 0 24px 64px rgba(76,29,149,0.35); background: #0f0720; }
        @media (max-width: 559px) {
          .dp-controls { padding: 0.5rem 0.65rem; }
          .dp-radio { font-size: 0.82rem; }
          .dp-canvas { height: min(58vw, 268px); min-height: 220px; }
        }
      `}</style>
    </div>
  );
}

function MotionControls(props: {
  pattern: DpPattern;
  onPatternChange: (p: DpPattern) => void;
  userTap: UserTap;
  onUserTap: (t: UserTap) => void;
  needsTapChoice: boolean;
  attemptCancel: () => void;
  resetFlow: () => void;
  reduced: boolean;
}) {
  const { pattern, onPatternChange, userTap, onUserTap, needsTapChoice, attemptCancel, resetFlow, reduced } = props;
  return (
    <div className="dp-controls" role="group" aria-label="Dark pattern simulation controls">
      <fieldset className="dp-patterns">
        <legend className="dp-legend">Cancellation UX pattern</legend>
        <label className="dp-radio">
          <input type="radio" name="dp-pattern" checked={pattern === "honest"} onChange={() => onPatternChange("honest")} />
          Honest — clear equal choices
        </label>
        <label className="dp-radio">
          <input type="radio" name="dp-pattern" checked={pattern === "shame"} onChange={() => onPatternChange("shame")} />
          Confirm shaming
        </label>
        <label className="dp-radio">
          <input type="radio" name="dp-pattern" checked={pattern === "roach"} onChange={() => onPatternChange("roach")} />
          Roach motel maze
        </label>
        <label className="dp-radio">
          <input type="radio" name="dp-pattern" checked={pattern === "trick"} onChange={() => onPatternChange("trick")} />
          Misdirection (pre-checked)
        </label>
      </fieldset>
      {needsTapChoice && (
        <div className="dp-tap">
          <fieldset>
            <legend>Simulate user taps</legend>
            <label className="dp-radio">
              <input type="radio" name="dp-tap" checked={userTap === "exit"} onChange={() => onUserTap("exit")} />
              Hunt for the real exit
            </label>
            <label className="dp-radio">
              <input type="radio" name="dp-tap" checked={userTap === "trap"} onChange={() => onUserTap("trap")} />
              Tap the loud primary CTA
            </label>
          </fieldset>
        </div>
      )}
      <MotionButtons attemptCancel={attemptCancel} resetFlow={resetFlow} reduced={reduced} />
    </div>
  );
}

function MotionButtons({
  attemptCancel,
  resetFlow,
  reduced,
}: {
  attemptCancel: () => void;
  resetFlow: () => void;
  reduced: boolean;
}) {
  const onAttempt = () => {
    if (!reduced) gsap.fromTo(".dp-canvas", { scale: 1 }, { scale: 1.01, duration: 0.12, yoyo: true, repeat: 1 });
    attemptCancel();
  };
  return (
    <div className="dp-actions">
      <button type="button" onClick={onAttempt}>
        Attempt cancel
      </button>
      <button type="button" className="secondary" onClick={resetFlow}>
        Reset flow
      </button>
    </div>
  );
}