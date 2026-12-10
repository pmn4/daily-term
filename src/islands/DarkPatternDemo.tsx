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

function drawDoneBanner(ctx: CanvasRenderingContext2D, cx: number, cy: number, ww: number, pulse: number) {
  const mw = Math.min(ww * 0.5, 280);
  const mh = 88;
  const x = cx - mw / 2;
  const y = cy - mh / 2;
  ctx.save();
  const bounce = 1 + pulse * 0.015;
  ctx.translate(cx, cy);
  ctx.scale(bounce, bounce);
  ctx.translate(-cx, -cy);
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
  mode: ModalMode,
  pulse: number
) {
  const mw = Math.min(ww * 0.56, 320);
  const mh = mode === "shame" ? 178 : mode === "checkout" ? 168 : mode === "charged" ? 130 : mode === "roach" ? 150 : 140;
  const x = cx - mw / 2;
  const y = cy - mh / 2;
  const shame = mode === "shame";
  const maze = mode === "roach";
  const checkout = mode === "checkout";
  const charged = mode === "charged";
  ctx.save();
  const bounce = 1 + pulse * 0.02;
  ctx.translate(cx, cy);
  ctx.scale(bounce, bounce);
  ctx.translate(-cx, -cy);
  ctx.fillStyle = "rgba(15,23,42,0.94)";
  ctx.strokeStyle = shame || charged ? "rgba(251,113,133,0.55)" : "rgba(148,163,184,0.4)";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(x, y, mw, mh, 14);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = "#e2e8f0";
  ctx.font = "600 13px system-ui, sans-serif";
  ctx.textAlign = "left";
  const title = charged
    ? "You're enrolled in premium"
    : checkout
      ? "Cancel subscription"
      : maze
        ? "One more survey…"
        : shame
          ? "Wait — don't leave!"
          : "Cancel subscription?";
  ctx.fillText(title, x + 16, y + 28);
  ctx.fillStyle = "#94a3b8";
  ctx.font = "12px system-ui, sans-serif";
  const sub = charged
    ? "Premium support — $19/mo (added today)"
    : checkout
      ? "Uncheck add-ons you don't want before confirming."
      : shame
        ? "You'll lose exclusive perks forever."
        : maze
          ? "Tell us why (required) before you go."
          : "We'll stop billing at period end.";
  ctx.fillText(sub, x + 16, y + 48);

  if (checkout) {
    ctx.strokeStyle = "#f472b6";
    ctx.lineWidth = 2;
    ctx.strokeRect(x + 16, y + 60, 16, 16);
    ctx.fillStyle = "#f472b6";
    ctx.fillRect(x + 19, y + 63, 10, 10);
    ctx.fillStyle = "#fecdd3";
    ctx.font = "600 12px system-ui, sans-serif";
    ctx.fillText("Add premium support ($19/mo)", x + 40, y + 73);
    ctx.fillStyle = "#f9a8d4";
    ctx.font = "11px system-ui, sans-serif";
    ctx.fillText("Pre-selected · easy to miss", x + 40, y + 88);
  }

  const primaryW = shame || charged ? mw - 32 : checkout ? mw - 32 : (mw - 40) / 2;
  const primaryH = shame ? 44 : 36;
  const primaryX = x + 16;
  const bottomPad = shame ? 30 : 14;
  const primaryY = y + mh - primaryH - bottomPad;
  const grad = ctx.createLinearGradient(primaryX, primaryY, primaryX, primaryY + primaryH);
  grad.addColorStop(0, shame || charged ? "#fb7185" : "#6366f1");
  grad.addColorStop(1, shame || charged ? "#e11d48" : "#4f46e5");
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.roundRect(primaryX, primaryY, primaryW, primaryH, 10);
  ctx.fill();
  ctx.fillStyle = "#fff";
  ctx.font = shame ? "bold 13px system-ui, sans-serif" : "600 12px system-ui, sans-serif";
  ctx.textAlign = "center";
  const primaryLabel = charged
    ? "Undo (buried in settings)"
    : checkout
      ? "Confirm cancellation"
      : shame
        ? "Keep my benefits!"
        : maze
          ? "Continue"
          : "Confirm cancel";
  ctx.fillText(primaryLabel, primaryX + primaryW / 2, primaryY + primaryH / 2 + 4);

  if (!shame && !charged && !checkout) {
    const secW = (mw - 40) / 2;
    const secX = x + 24 + secW;
    ctx.fillStyle = "rgba(51,65,85,0.9)";
    ctx.beginPath();
    ctx.roundRect(secX, primaryY, secW, primaryH, 10);
    ctx.fill();
    ctx.fillStyle = "#cbd5e1";
    ctx.font = "600 12px system-ui, sans-serif";
    ctx.fillText(maze ? "Back" : "Stay", secX + secW / 2, primaryY + primaryH / 2 + 4);
  } else if (shame) {
    // Small exit link: de-emphasized but ~4.5:1 on modal panel (#0f172a family)
    ctx.fillStyle = "#94a3b8";
    ctx.font = "11px system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("no thanks, I hate saving money", cx, y + mh - 10);
  }
  ctx.restore();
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
    const w = c.width / (devicePixelRatio || 1);
    const h = c.height / (devicePixelRatio || 1);
    const s = sim.current;
    const poseFile = poseFor(s);
    const layout = layoutStage(pack, w, h, poseFile);
    ctx.clearRect(0, 0, w, h);
    drawBackdrop(ctx, pack, w, h);

    if (s.canceled) {
      drawDoneBanner(ctx, layout.modalCx, layout.modalCy, w, s.modalPulse);
    } else if (s.pattern === "trick" && s.trapped) {
      drawUiModal(ctx, layout.modalCx, layout.modalCy, w, "charged", s.modalPulse);
    } else if (s.pattern === "trick" && s.step === 0) {
      drawUiModal(ctx, layout.modalCx, layout.modalCy, w, "checkout", s.modalPulse);
    } else if (s.step > 0 || s.trapped) {
      const mode: ModalMode =
        s.pattern === "shame" ? "shame" : s.pattern === "roach" ? "roach" : "honest";
      drawUiModal(ctx, layout.modalCx, layout.modalCy, w, mode, s.modalPulse);
    }

    const mazeFx = assetByFile(pack, "fx-maze-modals.webp");
    const sparkFx = assetByFile(pack, "fx-spark-trap.webp");
    const fxScale = layout.scale * 0.55;
    if (s.pattern === "roach" && s.step >= 2 && mazeFx && !s.canceled) {
      drawSprite(ctx, mazeFx.img, mazeFx.meta, layout.modalCx + 20, layout.modalCy, fxScale * 0.9, { alpha: 0.4 });
    }
    if ((s.trapped || s.sparkle > 0.2) && sparkFx) {
      drawSprite(ctx, sparkFx.img, sparkFx.meta, layout.modalCx, layout.modalCy - 30, fxScale, {
        alpha: 0.25 + s.sparkle * 0.4,
      });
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
    const dpr = Math.min(devicePixelRatio || 1, 2);
    const resize = () => {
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