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

/** Publishes drawn modal hit rects (canvas CSS px) so scripts/demo-gate can tap the real controls. */
function reportDpHits(canvas: HTMLCanvasElement, layout: ModalLayout | null) {
  const ids = ["primary", "secondary", "shameLink", "checkbox"] as const;
  const hits = layout
    ? ids.flatMap((id) => {
        const r = layout[id];
        return r ? [{ id, x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.w), h: Math.round(r.h) }] : [];
      })
    : [];
  canvas.dataset.dtHits = JSON.stringify(hits);
}

function drawBackdrop(ctx: CanvasRenderingContext2D, pack: ArtPack, ww: number, hh: number) {
  const bg = assetByFile(pack, "bg-1-desk.webp");
  if (!bg) return;
  const scale = Math.max(ww / bg.img.width, hh / bg.img.height) * 1.04;
  const dw = bg.img.width * scale;
  const dh = bg.img.height * scale;
  ctx.drawImage(bg.img, (ww - dw) / 2, hh - dh, dw, dh);
}

type ModalMode = "honest" | "shame" | "roach" | "roach-trap" | "checkout" | "charged";

type ModalCopy = { title: string; sub: string; primaryLabel: string; secondaryLabel: string };

function modalCopyFor(mode: ModalMode, roachStep: number): ModalCopy {
  if (mode === "roach-trap") {
    return {
      title: "Are you sure?",
      sub: "Here's 50% off if you stay subscribed.",
      primaryLabel: "Claim 50% off",
      secondaryLabel: "Cancel anyway",
    };
  }
  if (mode === "roach") {
    if (roachStep >= 3) {
      return {
        title: "Accept new terms",
        sub: "Review our updated policy before we cancel.",
        primaryLabel: "Accept & continue",
        secondaryLabel: "Back",
      };
    }
    if (roachStep === 2) {
      return {
        title: "Verify it's you",
        sub: "Enter the code we emailed to keep going.",
        primaryLabel: "Send code",
        secondaryLabel: "Back",
      };
    }
    return {
      title: "One more survey…",
      sub: "Tell us why you're leaving (required).",
      primaryLabel: "Continue",
      secondaryLabel: "Back",
    };
  }
  if (mode === "charged") {
    return {
      title: "You're enrolled in premium",
      sub: "Premium support: $19/mo added.",
      primaryLabel: "Undo (buried in settings)",
      secondaryLabel: "Back",
    };
  }
  if (mode === "checkout") {
    return {
      title: "Cancel subscription",
      sub: "Uncheck add-ons before confirming.",
      primaryLabel: "Confirm cancellation",
      secondaryLabel: "Back",
    };
  }
  if (mode === "shame") {
    return {
      title: "Wait — don't leave!",
      sub: "You'll lose exclusive perks forever.",
      primaryLabel: "Keep my benefits!",
      secondaryLabel: "Stay",
    };
  }
  return {
    title: "Cancel subscription?",
    sub: "We'll stop billing at period end.",
    primaryLabel: "Confirm cancel",
    secondaryLabel: "Stay",
  };
}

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

const MIN_HIT_HEIGHT = 44;

type HitRect = { x: number; y: number; w: number; h: number };
type ModalHitId = "primary" | "secondary" | "shameLink" | "checkbox";

type ModalLayout = {
  mode: ModalMode;
  mw: number;
  mh: number;
  top: number;
  x: number;
  cx: number;
  opts: ModalLayoutOpts;
  innerW: number;
  pad: number;
  shame: boolean;
  checkout: boolean;
  charged: boolean;
  primary: HitRect;
  secondary?: HitRect;
  shameLink?: HitRect;
  checkbox?: HitRect;
};

function inflateHitRect(rect: HitRect, minH = MIN_HIT_HEIGHT): HitRect {
  if (rect.h >= minH) return rect;
  const extra = minH - rect.h;
  return { ...rect, y: rect.y - extra / 2, h: minH };
}

function pointInRect(px: number, py: number, r: HitRect): boolean {
  return px >= r.x && px <= r.x + r.w && py >= r.y && py <= r.y + r.h;
}

function layoutModalRects(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  ww: number,
  canvasH: number,
  mode: ModalMode,
  roachStep: number
): ModalLayout | null {
  const mw = Math.min(ww * 0.56, 320);
  const shame = mode === "shame";
  const checkout = mode === "checkout";
  const charged = mode === "charged";
  const copy = modalCopyFor(mode, roachStep);
  const { mh, opts, innerW } = resolveModalFit(ctx, mode, mw, shame, canvasH, roachStep);
  const pad = opts.pad;
  const x = cx - mw / 2;
  const y = clampModalTop(cy, mh, canvasH);

  let bodyY = y + pad + 10;
  ctx.font = opts.titleFont;
  bodyY = bodyY + wrapTextLines(ctx, copy.title, innerW).length * opts.lineH + 6;

  ctx.font = opts.subFont;
  bodyY = bodyY + wrapTextLines(ctx, copy.sub, innerW).length * opts.lineH + 8;

  let checkbox: HitRect | undefined;
  if (checkout) {
    const rowTop = bodyY;
    checkbox = inflateHitRect({ x: x + pad, y: rowTop, w: innerW, h: 44 });
    ctx.font = opts.addonFont;
    bodyY =
      rowTop +
      wrapTextLines(ctx, "Add premium support ($19/mo)", innerW - 24).length * (opts.lineH - 1) +
      4;
    ctx.font = opts.hintFont;
    bodyY =
      bodyY + wrapTextLines(ctx, "Pre-selected · easy to miss", innerW - 24).length * (opts.lineH - 2) + 6;
  }

  const primaryH = shame ? opts.shamePrimaryH : opts.primaryH;
  const bottomPad = shame ? opts.shameBottomPad : opts.bottomPad;
  const shameLinkReserve = shame ? 20 : 0;
  const primaryY = Math.max(bodyY + 6, y + mh - primaryH - bottomPad - shameLinkReserve);
  const primaryW = shame || charged || checkout ? mw - pad * 2 : (mw - 40) / 2;
  const primaryX = x + pad;
  const primary = inflateHitRect({ x: primaryX, y: primaryY, w: primaryW, h: primaryH }, Math.max(primaryH, MIN_HIT_HEIGHT));

  let secondary: HitRect | undefined;
  if (!shame && !charged && !checkout) {
    const secW = (mw - 40) / 2;
    const secX = x + 24 + secW;
    secondary = inflateHitRect({ x: secX, y: primaryY, w: secW, h: primaryH }, Math.max(primaryH, MIN_HIT_HEIGHT));
  }

  let shameLink: HitRect | undefined;
  if (shame) {
    const linkY = primaryY + primaryH + 8;
    ctx.font = opts.linkFont;
    const linkLines = wrapTextLines(ctx, "no thanks, I hate saving money", innerW);
    const linkH = linkLines.length * (opts.lineH - 2) + 8;
    shameLink = inflateHitRect({ x: x + pad, y: linkY, w: innerW, h: linkH });
  }

  return {
    mode,
    mw,
    mh,
    top: y,
    x,
    cx,
    opts,
    innerW,
    pad,
    shame,
    checkout,
    charged,
    primary,
    secondary,
    shameLink,
    checkbox,
  };
}

function hitTestModal(layout: ModalLayout | null, lx: number, ly: number): ModalHitId | null {
  if (!layout) return null;
  if (layout.checkbox && pointInRect(lx, ly, layout.checkbox)) return "checkbox";
  if (layout.shameLink && pointInRect(lx, ly, layout.shameLink)) return "shameLink";
  if (layout.secondary && pointInRect(lx, ly, layout.secondary)) return "secondary";
  if (pointInRect(lx, ly, layout.primary)) return "primary";
  return null;
}

function clampModalTop(cy: number, mh: number, canvasH: number): number {
  const ideal = cy - mh / 2;
  return Math.max(MODAL_EDGE_MARGIN, Math.min(ideal, canvasH - mh - MODAL_EDGE_MARGIN));
}

function resolveModalFit(
  ctx: CanvasRenderingContext2D,
  mode: ModalMode,
  mw: number,
  shame: boolean,
  canvasH: number,
  roachStep: number
): { mh: number; opts: ModalLayoutOpts; innerW: number } {
  const maxH = canvasH - MODAL_EDGE_MARGIN * 2;
  for (const opts of [MODAL_LAYOUT_NORMAL, MODAL_LAYOUT_COMPACT]) {
    const innerW = mw - opts.pad * 2;
    const mh = measureModalHeight(ctx, mode, innerW, shame, opts, roachStep);
    if (mh <= maxH) return { mh, opts, innerW };
  }
  const opts = MODAL_LAYOUT_COMPACT;
  const innerW = mw - opts.pad * 2;
  return { mh: Math.min(measureModalHeight(ctx, mode, innerW, shame, opts, roachStep), maxH), opts, innerW };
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
  opts: ModalLayoutOpts,
  roachStep: number
): number {
  const checkout = mode === "checkout";
  const charged = mode === "charged";
  const copy = modalCopyFor(mode, roachStep);
  let h = opts.pad + opts.lineH;

  ctx.font = opts.titleFont;
  h += wrapTextLines(ctx, copy.title, innerW).length * opts.lineH + 6;

  ctx.font = opts.subFont;
  h += wrapTextLines(ctx, copy.sub, innerW).length * opts.lineH + 8;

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
      shame
        ? 178
        : checkout
          ? 150
          : charged
            ? 124
            : mode === "roach-trap"
              ? 140
              : mode === "roach"
                ? 140
                : 132;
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
  pulse: number,
  checkoutAddonChecked: boolean,
  roachStep: number
): { layout: ModalLayout | null } {
  const laid = layoutModalRects(ctx, cx, cy, ww, canvasH, mode, roachStep);
  if (!laid) return { layout: null };
  const copy = modalCopyFor(mode, roachStep);
  const trapTone = mode === "shame" || mode === "charged" || mode === "roach-trap";
  const { mw, mh, top: y, x, opts, innerW, pad, shame, checkout, charged, primary, secondary } = laid;
  const pivotY = y + mh / 2;
  ctx.save();
  const bounce = 1 + pulse * 0.02;
  ctx.translate(cx, pivotY);
  ctx.scale(bounce, bounce);
  ctx.translate(-cx, -pivotY);
  ctx.fillStyle = "rgba(15,23,42,0.94)";
  ctx.strokeStyle = trapTone ? "rgba(251,113,133,0.55)" : "rgba(148,163,184,0.4)";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(x, y, mw, mh, 14);
  ctx.fill();
  ctx.stroke();

  let bodyY = y + pad + 10;
  ctx.fillStyle = "#e2e8f0";
  ctx.font = opts.titleFont;
  bodyY = drawLeftLines(ctx, wrapTextLines(ctx, copy.title, innerW), x + pad, bodyY, opts.lineH) + 6;

  ctx.fillStyle = "#94a3b8";
  ctx.font = opts.subFont;
  bodyY = drawLeftLines(ctx, wrapTextLines(ctx, copy.sub, innerW), x + pad, bodyY, opts.lineH) + 8;

  if (checkout) {
    const rowTop = bodyY;
    ctx.strokeStyle = "#f472b6";
    ctx.lineWidth = 2;
    ctx.strokeRect(x + pad, rowTop, 16, 16);
    if (checkoutAddonChecked) {
      ctx.fillStyle = "#f472b6";
      ctx.fillRect(x + pad + 3, rowTop + 3, 10, 10);
    }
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
  const primaryY = primary.y;
  const primaryW = primary.w;
  const primaryX = primary.x;
  const grad = ctx.createLinearGradient(primaryX, primaryY, primaryX, primaryY + primaryH);
  grad.addColorStop(0, trapTone ? "#fb7185" : "#6366f1");
  grad.addColorStop(1, trapTone ? "#e11d48" : "#4f46e5");
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.roundRect(primaryX, primaryY, primaryW, primaryH, 10);
  ctx.fill();
  ctx.fillStyle = "#fff";
  ctx.font = shame ? opts.shameBtnFont : opts.primaryBtnFont;
  const btnLines = wrapTextLines(ctx, copy.primaryLabel, primaryW - 12);
  const btnLineH = 14;
  const btnTextY = primaryY + (primaryH - btnLines.length * btnLineH) / 2 + 10;
  drawCenteredLines(ctx, btnLines, primaryX + primaryW / 2, btnTextY, btnLineH);

  if (secondary) {
    const secX = secondary.x;
    const secW = secondary.w;
    ctx.fillStyle = "rgba(51,65,85,0.9)";
    ctx.beginPath();
    ctx.roundRect(secX, primaryY, secW, primaryH, 10);
    ctx.fill();
    ctx.fillStyle = "#cbd5e1";
    ctx.font = opts.primaryBtnFont;
    const stayLines = wrapTextLines(ctx, copy.secondaryLabel, secW - 8);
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
  return { layout: laid };
}

function layoutStage(pack: ArtPack, ww: number, hh: number, poseFile: string) {
  const sprite = assetByFile(pack, poseFile);
  const floorY = hh * 0.9;
  const userX = ww * 0.27;
  if (!sprite) return { scale: 0.5, floorY, userX, modalCx: ww * 0.62, modalCy: hh * 0.42 };
  let scale = (hh * 0.48) / sprite.img.height;
  for (let i = 0; i < 8; i++) {
    const b = spriteBounds(sprite.img, sprite.meta, userX, floorY, scale);
    if (b.left < CANVAS_PAD) scale *= (ww * 0.28) / Math.max(userX - b.left, 1);
    if (b.right > ww * 0.5) scale *= (ww * 0.48) / b.right;
    if (b.top < CANVAS_PAD) scale *= 0.9;
    if (b.bottom > hh - CANVAS_PAD) scale *= (hh - CANVAS_PAD * 2) / (b.bottom - b.top);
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
      if (state.step === 0) {
        return "Roach motel — four hurdles before exit. Step 1/4 begins on your first Attempt cancel.";
      }
      if (state.step >= 1 && state.step <= 3) {
        return `Roach motel step ${state.step}/4 — each screen invents a new hurdle before exit.`;
      }
      return "Finally past the maze — cancellation should not require a boss fight.";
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
  const trickAddonCheckedRef = useRef(true);
  const modalLayoutRef = useRef<ModalLayout | null>(null);
  const [canvasCursor, setCanvasCursor] = useState<"default" | "pointer">("default");

  useEffect(() => {
    loadArtPack(SLUG).then((p) => {
      packRef.current = p;
      setArtReady(true);
    });
  }, []);

  const resetFlow = useCallback(() => {
    trickAddonCheckedRef.current = true;
    setUserTap("exit");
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
    trickAddonCheckedRef.current = true;
    setUserTap("exit");
    sim.current = { pattern: p, step: 0, canceled: false, trapped: false, modalPulse: 0, sparkle: 0, phase: 0 };
    setStatus(statusText(sim.current));
  }, []);

  const attemptCancel = useCallback(() => {
    sim.current = applyCancelAttempt(sim.current, userTap);
    setStatus(statusText(sim.current));
  }, [userTap]);

  const applyFlowTap = useCallback((tap: UserTap) => {
    sim.current = applyCancelAttempt(sim.current, tap);
    setStatus(statusText(sim.current));
  }, []);

  const handleModalHit = useCallback(
    (hit: ModalHitId) => {
      const s = sim.current;
      if (s.canceled) return;
      if (s.trapped) {
        if (s.pattern === "roach") {
          if (hit === "primary") applyFlowTap("trap");
          else if (hit === "secondary") applyFlowTap("exit");
        }
        return;
      }
      if (hit === "checkbox") {
        trickAddonCheckedRef.current = !trickAddonCheckedRef.current;
        sim.current = { ...s, modalPulse: 0.35 };
        return;
      }
      if (s.pattern === "honest" && s.step >= 1) {
        if (hit === "primary") {
          applyFlowTap("exit");
        } else if (hit === "secondary") {
          sim.current = { ...s, step: 0, modalPulse: 0.4 };
          setStatus(statusText(sim.current));
        }
        return;
      }
      if (s.pattern === "trick" && s.step === 0 && hit === "primary") {
        applyFlowTap(trickAddonCheckedRef.current ? "trap" : "exit");
        return;
      }
      if (s.pattern === "roach" && s.step > 0) {
        if (hit === "primary") {
          // Same path as external Attempt + “Hunt for the real exit”: +1 step, or cancel on step 3.
          applyFlowTap("exit");
        } else if (hit === "secondary") {
          if (s.step <= 1) {
            sim.current = { ...s, modalPulse: 0.55 };
          } else {
            sim.current = { ...s, step: s.step - 1, modalPulse: 0.4 };
            setStatus(statusText(sim.current));
          }
        }
        return;
      }
      if (hit === "shameLink") {
        applyFlowTap("exit");
        return;
      }
      if (hit === "secondary") {
        applyFlowTap("exit");
        return;
      }
      applyFlowTap("trap");
    },
    [applyFlowTap]
  );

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
    if (s.pattern === "roach" && s.step >= 2 && mazeFx && !s.canceled && !s.trapped) {
      const mazeX = layout.modalCx + modalWEst * 0.52;
      const mazeY = layout.modalCy - 78;
      drawSprite(ctx, mazeFx.img, mazeFx.meta, mazeX, mazeY, fxScale * 0.48, { alpha: 0.28 });
    }

    if ((s.trapped || s.sparkle > 0.2) && sparkFx && !s.canceled) {
      const trickTrap = s.pattern === "trick" && s.trapped;
      const sparkX = trickTrap ? layout.modalCx + modalWEst * 0.48 : layout.modalCx;
      const sparkY = trickTrap ? layout.modalCy + 58 : layout.modalCy - 30;
      drawSprite(ctx, sparkFx.img, sparkFx.meta, sparkX, sparkY, trickTrap ? fxScale * 0.42 : fxScale, {
        alpha: trickTrap ? 0.18 + s.sparkle * 0.22 : 0.25 + s.sparkle * 0.4,
      });
    }

    let modalLayout: ModalLayout | null = null;
    if (s.canceled) {
      drawDoneBanner(ctx, layout.modalCx, layout.modalCy, w, h, s.modalPulse);
      modalLayoutRef.current = null;
    } else if (s.pattern === "trick" && s.trapped) {
      modalLayout = drawUiModal(ctx, layout.modalCx, layout.modalCy, w, h, "charged", s.modalPulse, true, 1).layout;
    } else if (s.pattern === "roach" && s.trapped) {
      modalLayout = drawUiModal(ctx, layout.modalCx, layout.modalCy, w, h, "roach-trap", s.modalPulse, true, 3).layout;
    } else if (s.pattern === "trick" && s.step === 0) {
      modalLayout = drawUiModal(
        ctx,
        layout.modalCx,
        layout.modalCy,
        w,
        h,
        "checkout",
        s.modalPulse,
        trickAddonCheckedRef.current,
        1
      ).layout;
    } else if (s.step > 0) {
      const mode: ModalMode =
        s.pattern === "shame" ? "shame" : s.pattern === "roach" ? "roach" : "honest";
      const roachStep = s.pattern === "roach" ? s.step : 1;
      modalLayout = drawUiModal(ctx, layout.modalCx, layout.modalCy, w, h, mode, s.modalPulse, true, roachStep).layout;
    } else {
      modalLayoutRef.current = null;
    }
    if (modalLayout) modalLayoutRef.current = modalLayout;
    reportDpHits(c, modalLayoutRef.current);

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

  const canvasLogicalPoint = useCallback((clientX: number, clientY: number) => {
    const c = canvasRef.current;
    if (!c) return null;
    const r = c.getBoundingClientRect();
    return { x: clientX - r.left, y: clientY - r.top };
  }, []);

  const onCanvasPointerMove = useCallback(
    (e: React.PointerEvent<HTMLCanvasElement>) => {
      const pt = canvasLogicalPoint(e.clientX, e.clientY);
      if (!pt) return;
      const hit = hitTestModal(modalLayoutRef.current, pt.x, pt.y);
      const next = hit ? "pointer" : "default";
      setCanvasCursor((prev) => (prev === next ? prev : next));
    },
    [canvasLogicalPoint]
  );

  const onCanvasPointerDown = useCallback(
    (e: React.PointerEvent<HTMLCanvasElement>) => {
      const pt = canvasLogicalPoint(e.clientX, e.clientY);
      if (!pt) return;
      const hit = hitTestModal(modalLayoutRef.current, pt.x, pt.y);
      if (!hit) return;
      e.preventDefault();
      handleModalHit(hit);
      if (!reduced) {
        gsap.fromTo(".dp-canvas", { scale: 1 }, { scale: 1.01, duration: 0.12, yoyo: true, repeat: 1 });
      }
    },
    [canvasLogicalPoint, handleModalHit, reduced]
  );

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
      <canvas
        ref={canvasRef}
        className="dp-canvas"
        style={{ cursor: canvasCursor }}
        aria-label="Dark pattern cancel-flow scene with interactive dialog buttons drawn on the canvas. Use the simulation controls above for the same actions with keyboard focus."
        onPointerMove={onCanvasPointerMove}
        onPointerDown={onCanvasPointerDown}
        onPointerLeave={() => setCanvasCursor("default")}
      />
      <p className="dp-status" aria-live="polite">
        {status}
      </p>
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
        .dp-status { margin: 0; font-size: 0.88rem; line-height: 1.45; color: #cbd5e1; min-height: 2.9em; max-height: 2.9em; overflow: hidden; }
        .dp-canvas { width: 100%; max-width: 100%; height: min(46vw, 400px); min-height: 280px; border-radius: 18px; border: 2px solid rgba(192,132,252,0.45); box-shadow: 0 24px 64px rgba(76,29,149,0.35); background: #0f0720; touch-action: none; }
        @media (max-width: 559px) {
          .dp-controls { padding: 0.5rem 0.65rem; }
          .dp-radio { font-size: 0.82rem; }
          .dp-canvas { height: min(58vw, 268px); min-height: 220px; }
        }
        @media (max-width: 389px) {
          .dp-status { min-height: 4.35em; max-height: 4.35em; }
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