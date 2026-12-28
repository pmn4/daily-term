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
  type ArtAssetMeta,
  type ArtPack,
  type SpriteBounds,
} from "./art-pack";

/** Idle progress % — must match `resetLensState` and initial `sim`/`useState`. */
const IDLE_PROGRESS = 15;

const SLUG = "psychology";

/** FX pulse 1 → 0 over ~0.9s while still clearing instantly on user actions. */
const FX_DECAY_PER_S = 1 / 0.9;

export type PsyLens = "attention" | "emotion" | "habit";

function fxScaleFromCanvas(imgHeight: number, canvasH: number, heightFrac: number): number {
  return (canvasH * heightFrac) / imgHeight;
}

function clampSpriteAnchor(
  img: HTMLImageElement,
  meta: ArtAssetMeta,
  anchorX: number,
  anchorY: number,
  scale: number,
  bounds: { left: number; top: number; right: number; bottom: number }
): { x: number; y: number } {
  let x = anchorX;
  let y = anchorY;
  for (let pass = 0; pass < 4; pass++) {
    const b = spriteBounds(img, meta, x, y, scale);
    if (b.top < bounds.top) y += bounds.top - b.top;
    if (b.bottom > bounds.bottom) y -= b.bottom - bounds.bottom;
    if (b.right > bounds.right) x -= b.right - bounds.right;
    if (b.left < bounds.left) x += bounds.left - b.left;
  }
  return { x, y };
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

function drawBackdrop(ctx: CanvasRenderingContext2D, pack: ArtPack, ww: number, hh: number) {
  const bg = assetByFile(pack, "bg-1-desk.webp");
  if (!bg) return;
  const scale = Math.max(ww / bg.img.width, hh / bg.img.height) * 1.05;
  const dw = bg.img.width * scale;
  const dh = bg.img.height * scale;
  ctx.drawImage(bg.img, (ww - dw) / 2, hh - dh, dw, dh);
}

export function derivePsychologyStatus(
  lens: PsyLens,
  progress: number,
  stress: number,
  interrupts: number,
  habit: number,
  focusShield: boolean,
  cueActive: boolean,
  inFlight: boolean,
  lastEvent: string
): string {
  const prog = `Progress ${Math.round(progress)}%`;
  const tail = lastEvent ? ` — Last: ${lastEvent}` : "";
  if (lens === "attention") {
    const shield = focusShield ? "Focus\u00A0shield\u00A0on" : "Focus\u00A0shield\u00A0off";
    const fly = inFlight ? " · 1 in flight" : "";
    return `Attention · ${prog} · Interrupts ${interrupts} · ${shield}${fly}${tail}`;
  }
  if (lens === "emotion") {
    const fly = inFlight ? " · 1 in flight" : "";
    return `Emotion · ${prog} · Stress ${Math.round(stress)}%${fly} — mood steers the tradeoff${tail}`;
  }
  const cue = cueActive ? "Cue ringing" : "Cue idle";
  return `Habit · ${prog} · Groove ${habit}/6 · ${cue} — cue → routine → reward loop${tail}`;
}

function poseFile(
  lens: PsyLens,
  progress: number,
  stress: number,
  habit: number,
  interrupts: number,
  cueActive: boolean,
  meltdown: boolean
): string {
  if (progress >= 100) return "person-relieved.webp";
  if (meltdown) return "person-stressed.webp";
  if (lens === "habit" && habit >= 4) return "person-autopilot.webp";
  if (lens === "habit" && cueActive) return "person-distracted.webp";
  if (lens === "emotion" && stress >= 70) return "person-stressed.webp";
  if (lens === "emotion" && stress <= 35) return "person-calm.webp";
  if (lens === "attention" && interrupts > 0 && !cueActive) return "person-distracted.webp";
  if (lens === "attention" && interrupts >= 2) return "person-stressed.webp";
  return "person-focused.webp";
}

type SceneLayout = {
  charX: number;
  charFloor: number;
  charScale: number;
  hudX: number;
  hudW: number;
  hudTop: number;
};

const SPRITE_H = 276;

function hudPanelHeight(lens: PsyLens, cueActive: boolean): number {
  let h = 38;
  if (lens === "emotion") h += 34;
  if (lens === "habit") {
    h += 34;
    if (cueActive) h += 40;
  }
  return h + 8;
}

function layoutScene(ww: number, hh: number): SceneLayout {
  const margin = Math.max(10, ww * 0.035);
  const hudW = Math.min(ww < 400 ? ww * 0.3 : ww * 0.24, 132);
  const hudX = ww - margin - hudW;
  const hudTop = margin + 2;
  const charFloor = hh * 0.9;
  const charX = ww * 0.34 + margin * 0.5;
  const targetCharH = hh * (ww < 400 ? 0.5 : 0.54);
  const byHeight = targetCharH / SPRITE_H;
  const byWidth = (hudX - margin - charX) / 118;
  const charScale = Math.max(0.55, Math.min(byHeight, byWidth, ww < 400 ? 1.02 : 1.12));

  return {
    charX,
    charFloor,
    charScale,
    hudX,
    hudW,
    hudTop,
  };
}

export default function PsychologyDemo() {
  const reduced = useReducedMotion() ?? false;
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const statusElRef = useRef<HTMLParagraphElement>(null);
  const packRef = useRef<ArtPack | null>(null);
  const layoutRef = useRef<SceneLayout | null>(null);
  const boundsRef = useRef<SpriteBounds | null>(null);
  const workBurstTimerRef = useRef<ReturnType<typeof window.setTimeout> | null>(null);
  const simGenRef = useRef(0);

  const [lens, setLens] = useState<PsyLens>("attention");
  const [focusShield, setFocusShield] = useState(false);
  const [progress, setProgress] = useState(IDLE_PROGRESS);
  const [stress, setStress] = useState(28);
  const [interrupts, setInterrupts] = useState(0);
  const [habit, setHabit] = useState(1);
  const [cueActive, setCueActive] = useState(false);
  const [inFlight, setInFlight] = useState(false);
  const [meltdown, setMeltdown] = useState(false);
  const [lastEvent, setLastEvent] = useState("");
  const [artReady, setArtReady] = useState(false);
  const sim = useRef({
    lens: "attention" as PsyLens,
    progress: IDLE_PROGRESS,
    stress: 28,
    interrupts: 0,
    habit: 1,
    focusShield: false,
    cueActive: false,
    inFlight: false,
    meltdown: false,
    lastEvent: "",
    tickAcc: 0,
    alertPulse: 0,
    rewardPulse: 0,
  });

  const syncDom = useCallback(() => {
    const s = sim.current;
    setLens(s.lens);
    setProgress(s.progress);
    setStress(s.stress);
    setInterrupts(s.interrupts);
    setHabit(s.habit);
    setFocusShield(s.focusShield);
    setCueActive(s.cueActive);
    setInFlight(s.inFlight);
    setMeltdown(s.meltdown);
    setLastEvent(s.lastEvent);
  }, []);

  const publishCanvas = useCallback((canvas: HTMLCanvasElement) => {
    const s = sim.current;
    canvas.dataset.dtPsyLens = s.lens;
    canvas.dataset.dtPsyProgress = String(Math.round(s.progress));
    canvas.dataset.dtPsyStress = String(Math.round(s.stress));
    canvas.dataset.dtPsyInterrupts = String(s.interrupts);
    canvas.dataset.dtPsyHabit = String(s.habit);
    canvas.dataset.dtPsyFocus = s.focusShield ? "1" : "0";
    canvas.dataset.dtPsyCue = s.cueActive ? "1" : "0";
    canvas.dataset.dtPsyInFlight = s.inFlight ? "1" : "0";
    canvas.dataset.dtPsyMeltdown = s.meltdown ? "1" : "0";
    canvas.dataset.dtPsyLast = s.lastEvent;
    const pose = poseFile(s.lens, s.progress, s.stress, s.habit, s.interrupts, s.cueActive, s.meltdown);
    canvas.dataset.dtPsyPose = pose.replace("person-", "").replace(".webp", "");
  }, []);

  const syncStatus = useCallback(() => {
    const s = sim.current;
    const text = derivePsychologyStatus(
      s.lens,
      s.progress,
      s.stress,
      s.interrupts,
      s.habit,
      s.focusShield,
      s.cueActive,
      s.inFlight,
      s.lastEvent
    );
    if (statusElRef.current) statusElRef.current.textContent = text;
    const c = canvasRef.current;
    if (c) publishCanvas(c);
  }, [publishCanvas]);

  const clampProgress = (v: number) => Math.max(0, Math.min(100, v));

  const clearWorkBurstTimer = useCallback(() => {
    if (workBurstTimerRef.current !== null) {
      window.clearTimeout(workBurstTimerRef.current);
      workBurstTimerRef.current = null;
    }
  }, []);

  const resetLensState = useCallback((next: PsyLens) => {
    clearWorkBurstTimer();
    simGenRef.current += 1;
    const s = sim.current;
    s.lens = next;
    s.progress = IDLE_PROGRESS;
    s.stress = next === "emotion" ? 35 : 28;
    s.interrupts = 0;
    s.habit = next === "habit" ? 2 : 0;
    s.cueActive = next === "habit";
    s.focusShield = false;
    s.inFlight = false;
    s.meltdown = false;
    s.lastEvent = next === "habit" ? "habit cue arrived" : "";
    s.tickAcc = 0;
    s.alertPulse = 0;
    s.rewardPulse = 0;
    syncStatus();
    syncDom();
  }, [clearWorkBurstTimer, syncDom, syncStatus]);

  const paint = useCallback(() => {
    const c = canvasRef.current;
    const pack = packRef.current;
    if (!c || !pack?.ready) return;
    const ctx = c.getContext("2d");
    if (!ctx) return;
    const dpr = getCanvasDpr();
    const ww = c.width / dpr;
    const hh = c.height / dpr;
    const s = sim.current;
    const layout = layoutScene(ww, hh);
    layoutRef.current = layout;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, ww, hh);
    drawBackdrop(ctx, pack, ww, hh);

    const pose = poseFile(s.lens, s.progress, s.stress, s.habit, s.interrupts, s.cueActive, s.meltdown);
    const sprite = assetByFile(pack, pose);
    if (sprite) {
      drawSprite(ctx, sprite.img, sprite.meta, layout.charX, layout.charFloor, layout.charScale);
      boundsRef.current = spriteBounds(sprite.img, sprite.meta, layout.charX, layout.charFloor, layout.charScale);
      reportStageCharacterMetrics(c, boundsRef.current, ww, hh);
    } else {
      reportStageCharacterMetrics(c, null, ww, hh);
    }

    const { hudX, hudW, hudTop } = layout;
    const panelH = hudPanelHeight(s.lens, s.cueActive);
    roundRect(ctx, hudX - 5, hudTop - 3, hudW + 10, panelH, 10);
    ctx.fillStyle = "rgba(15,23,42,0.88)";
    ctx.fill();
    ctx.strokeStyle = "rgba(196,181,253,0.45)";
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.fillStyle = "#e9d5ff";
    ctx.font = `700 ${ww < 400 ? 9 : 10}px system-ui,sans-serif`;
    ctx.textAlign = "left";
    ctx.fillText("Report draft", hudX, hudTop + 13);

    const barY = hudTop + 20;
    const barH = 9;
    ctx.fillStyle = "rgba(51,65,85,0.9)";
    roundRect(ctx, hudX, barY, hudW, barH, 4);
    ctx.fill();
    ctx.fillStyle = "#a78bfa";
    roundRect(ctx, hudX, barY, hudW * (s.progress / 100), barH, 4);
    ctx.fill();

    if (s.lens === "emotion") {
      ctx.fillStyle = "#fecaca";
      ctx.font = `600 ${ww < 400 ? 8 : 9}px system-ui,sans-serif`;
      ctx.fillText(`Stress ${Math.round(s.stress)}%`, hudX, barY + 22);
      ctx.fillStyle = "rgba(127,29,29,0.5)";
      roundRect(ctx, hudX, barY + 26, hudW, barH, 4);
      ctx.fill();
      ctx.fillStyle = s.stress >= 85 ? "#f87171" : "#fb923c";
      roundRect(ctx, hudX, barY + 26, hudW * (s.stress / 100), barH, 4);
      ctx.fill();
    }

    if (s.lens === "habit") {
      ctx.fillStyle = "#fcd34d";
      ctx.font = `600 ${ww < 400 ? 8 : 9}px system-ui,sans-serif`;
      ctx.fillText(`Groove ${s.habit}/6`, hudX, barY + 22);
      for (let i = 0; i < 6; i++) {
        const dx = hudX + i * (hudW / 6 + 1.5);
        ctx.fillStyle = i < s.habit ? "rgba(251,191,36,0.9)" : "rgba(71,85,105,0.6)";
        roundRect(ctx, dx, barY + 26, hudW / 6 - 2, 7, 3);
        ctx.fill();
      }
      if (s.cueActive) {
        const cueY = barY + 38;
        roundRect(ctx, hudX, cueY, hudW, 28, 6);
        ctx.fillStyle = "rgba(251,191,36,0.22)";
        ctx.fill();
        ctx.strokeStyle = "rgba(251,191,36,0.6)";
        ctx.stroke();
        ctx.fillStyle = "#fef3c7";
        ctx.font = `600 ${ww < 400 ? 7.5 : 8.5}px system-ui,sans-serif`;
        ctx.fillText("Phone buzz — autopilot?", hudX + 5, cueY + 18);
      }
    }

    const stageFxBounds = {
      left: 8,
      top: 10,
      right: hudX - 12,
      bottom: Math.min(hh - 10, layout.charFloor - layout.charScale * 40),
    };

    if (s.lens === "attention" && s.alertPulse > 0.04) {
      const fx = assetByFile(pack, "fx-alert.webp");
      if (fx) {
        const alpha = Math.min(1, s.alertPulse);
        const sc = fxScaleFromCanvas(fx.img.height, hh, ww < 400 ? 0.28 : 0.24);
        const guessX = layout.charX + layout.charScale * 130;
        const guessY = hh * 0.36;
        const { x: nx, y: ny } = clampSpriteAnchor(fx.img, fx.meta, guessX, guessY, sc, stageFxBounds);
        ctx.save();
        ctx.globalAlpha = alpha;
        drawSprite(ctx, fx.img, fx.meta, nx, ny, sc);
        ctx.restore();
      }
    }

    if (s.rewardPulse > 0.04) {
      const fx = assetByFile(pack, "fx-reward.webp");
      if (fx) {
        const alpha = Math.min(1, s.rewardPulse);
        const sc = fxScaleFromCanvas(fx.img.height, hh, ww < 400 ? 0.26 : 0.22);
        const guessX = layout.charX + layout.charScale * 100;
        const guessY = hh * 0.44;
        const { x: rx, y: ry } = clampSpriteAnchor(fx.img, fx.meta, guessX, guessY, sc, stageFxBounds);
        ctx.save();
        ctx.globalAlpha = alpha;
        drawSprite(ctx, fx.img, fx.meta, rx, ry, sc);
        ctx.restore();
      }
    }

    if (s.lens === "habit" && s.cueActive) {
      const loop = assetByFile(pack, "fx-loop.webp");
      if (loop) {
        const panelPad = 6;
        const panelInner = {
          left: hudX + panelPad,
          top: hudTop + panelPad,
          right: hudX + hudW - panelPad,
          bottom: hudTop + panelH - panelPad,
        };
        const loopSc = Math.min((hudW * 0.22) / loop.img.width, 26 / loop.img.height);
        const guessX = panelInner.right - 4;
        const guessY = panelInner.bottom - 4;
        const { x: lx, y: ly } = clampSpriteAnchor(loop.img, loop.meta, guessX, guessY, loopSc, panelInner);
        drawSprite(ctx, loop.img, loop.meta, lx, ly, loopSc);
      }
    }

    c.dataset.dtHits = "[]";
    publishCanvas(c);
  }, [publishCanvas]);

  useEffect(() => {
    let cancelled = false;
    loadArtPack(SLUG).then((pack) => {
      if (cancelled) return;
      packRef.current = pack;
      setArtReady(pack.ready);
    });
    return () => {
      cancelled = true;
      clearWorkBurstTimer();
    };
  }, [clearWorkBurstTimer]);

  useEffect(() => {
    if (artReady) syncStatus();
  }, [artReady, syncStatus]);

  useEffect(() => {
    if (!artReady) return;
    const c = canvasRef.current;
    if (!c) return;
    const host = c.parentElement;
    const resize = () => {
      const dpr = getCanvasDpr();
      const containerW = host?.clientWidth ?? 0;
      if (containerW < 4) return;
      const cssH = c.getBoundingClientRect().height;
      const h = Math.max(200, cssH > 4 ? cssH : containerW * 0.58);
      const w = containerW;
      c.width = Math.round(w * dpr);
      c.height = Math.round(h * dpr);
      paint();
    };
    resize();
    const ro = new ResizeObserver(() => requestAnimationFrame(resize));
    if (host) ro.observe(host);
    ro.observe(c);
    let raf = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const s = sim.current;
      if (s.alertPulse > 0) s.alertPulse = Math.max(0, s.alertPulse - dt * FX_DECAY_PER_S);
      if (s.rewardPulse > 0) s.rewardPulse = Math.max(0, s.rewardPulse - dt * FX_DECAY_PER_S);
      s.tickAcc += dt;
      if (!s.inFlight && s.progress < 100) {
        if (s.lens === "attention" && s.tickAcc >= 3) {
          s.tickAcc = 0;
          if (!s.focusShield) {
            s.interrupts += 1;
            s.progress = clampProgress(s.progress - 12);
            s.lastEvent = "notification stole focus";
            s.alertPulse = 1;
            syncStatus();
            syncDom();
          }
        }
        if (s.lens === "emotion") {
          s.stress = clampProgress(Math.min(78, s.stress + dt * 4));
          syncStatus();
        }
        if (s.lens === "habit" && !s.cueActive && s.tickAcc >= 4) {
          s.tickAcc = 0;
          s.cueActive = true;
          s.lastEvent = "habit cue arrived";
          syncStatus();
          syncDom();
        }
      }
      paint();
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
    };
  }, [artReady, paint, syncDom, syncStatus]);

  const workBurst = useCallback(() => {
    const s = sim.current;
    if (s.inFlight || s.progress >= 100) return;
    clearWorkBurstTimer();
    const burstGen = simGenRef.current;
    s.inFlight = true;
    s.alertPulse = 0;
    s.lastEvent = "deep work burst";
    syncStatus();
    syncDom();
    workBurstTimerRef.current = window.setTimeout(
      () => {
        workBurstTimerRef.current = null;
        if (burstGen !== simGenRef.current) return;
        s.progress = clampProgress(s.progress + 18);
        s.inFlight = false;
        if (s.progress >= 100) s.lastEvent = "draft finished calm";
        syncStatus();
        syncDom();
      },
      reduced ? 0 : 420
    );
  }, [clearWorkBurstTimer, reduced, syncDom, syncStatus]);

  const onLens = (next: PsyLens) => resetLensState(next);

  const toggleShield = () => {
    const s = sim.current;
    s.focusShield = !s.focusShield;
    s.alertPulse = 0;
    s.lastEvent = s.focusShield ? "focus shield raised" : "shield dropped — pings return";
    syncStatus();
    syncDom();
  };

  const resetAll = () => resetLensState(sim.current.lens);

  const applyChoice = useCallback(
    (id: string) => {
      const s = sim.current;
      if (s.inFlight) return;
      if (s.lens === "emotion") {
        if (id === "breathe") {
          s.stress = clampProgress(s.stress - 32);
          s.progress = clampProgress(s.progress + 10);
          s.lastEvent = "regulated stress — calm step (+10% progress)";
          s.meltdown = false;
        } else if (id === "push") {
          s.progress = clampProgress(s.progress + 22);
          s.stress = clampProgress(s.stress + 20);
          if (s.stress >= 100) {
            s.meltdown = true;
            s.progress = clampProgress(s.progress - 28);
            s.stress = 82;
            s.lastEvent = "amygdala hijack — progress lost";
          } else {
            s.lastEvent = "pushed through while heated";
          }
        }
      }
      if (s.lens === "habit") {
        if (id === "open" || id === "phone") {
          s.habit = Math.min(6, s.habit + 1);
          s.progress = clampProgress(s.progress - 14);
          s.cueActive = false;
          s.tickAcc = 0;
          s.lastEvent = "quick dopamine hit — groove deepened";
          s.rewardPulse = 1;
        } else if (id === "resist") {
          s.habit = Math.max(0, s.habit - 1);
          s.progress = clampProgress(s.progress + 14);
          s.cueActive = false;
          s.tickAcc = 0;
          s.lastEvent = "broke the autopilot loop";
        }
      }
      syncStatus();
      syncDom();
    },
    [syncDom, syncStatus]
  );

  return (
    <div className="dt-demo-root psy">
      <fieldset className="psy-lenses">
        <legend className="psy-legend">Lens</legend>
        <label className="psy-radio">
          <input type="radio" name="psy-lens" checked={lens === "attention"} onChange={() => onLens("attention")} />
          Attention — pings vs protected focus
        </label>
        <label className="psy-radio">
          <input type="radio" name="psy-lens" checked={lens === "emotion"} onChange={() => onLens("emotion")} />
          Emotion — hot state bends tradeoffs
        </label>
        <label className="psy-radio">
          <input type="radio" name="psy-lens" checked={lens === "habit"} onChange={() => onLens("habit")} />
          Habit — cue, routine, reward groove
        </label>
      </fieldset>

      <div className="psy-mode-row">
        <div className="psy-mode-inner">
          {lens === "attention" && (
            <div className="psy-actions">
              <label className="dt-toggle">
                <input type="checkbox" checked={focusShield} onChange={toggleShield} />
                <span className="dt-toggle-ui" aria-hidden="true" />
                Focus shield
              </label>
              <button type="button" onClick={workBurst}>
                Work burst
              </button>
            </div>
          )}
          {lens === "emotion" && (
            <div className="psy-actions">
              <button type="button" onClick={() => applyChoice("breathe")}>
                Pause &amp; breathe
              </button>
              <button type="button" onClick={() => applyChoice("push")}>
                Push through
              </button>
            </div>
          )}
          {lens === "habit" && (
            <div className="psy-actions">
              <button
                type="button"
                className={cueActive ? undefined : "psy-waiting"}
                aria-disabled={!cueActive || undefined}
                aria-label={cueActive ? "Open feed" : "Open feed — waiting for habit cue"}
                onClick={() => {
                  if (!cueActive) return;
                  applyChoice("open");
                }}
              >
                Open feed
              </button>
              <button
                type="button"
                className={cueActive ? undefined : "psy-waiting"}
                aria-disabled={!cueActive || undefined}
                aria-label={cueActive ? "Put phone away" : "Put phone away — waiting for habit cue"}
                onClick={() => {
                  if (!cueActive) return;
                  applyChoice("resist");
                }}
              >
                Put phone away
              </button>
            </div>
          )}
        </div>
        <button type="button" className="psy-reset secondary" onClick={resetAll}>
          Reset
        </button>
      </div>

      <canvas
        ref={canvasRef}
        className="psy-canvas"
        aria-label="Psychology demo: attention limits, emotional tradeoffs, and habit loops while finishing a report."
      />
      <p ref={statusElRef} className="psy-status" aria-live="polite" />
      <style>{`${demoChromeCss}
        .psy { display: flex; flex-direction: column; gap: 0.55rem; --demo-accent: #c4b5fd; }
        .psy-lenses { margin: 0; padding: 0.65rem 0.75rem; border-radius: 14px; background: rgba(24,17,45,0.92); border: 1px solid rgba(196,181,253,0.35); }
        .psy-mode-row { min-height: 5.75rem; display: flex; flex-wrap: wrap; align-items: center; gap: 0.5rem; justify-content: space-between; }
        .psy-mode-inner { flex: 1 1 12rem; min-width: 0; display: flex; align-items: center; min-height: 44px; }
        .psy-reset { flex: 0 0 auto; padding: 0.55rem 0.85rem; border-radius: 10px; border: 1px solid rgba(148,163,184,0.35); color: #cbd5e1; background: rgba(15,23,42,0.88); cursor: pointer; }
        .psy-legend { font-size: 0.82rem; color: #a78bfa; padding: 0 0.2rem 0.35rem; }
        .psy-radio { display: flex; align-items: center; gap: 0.45rem; min-height: 44px; font-size: 0.86rem; cursor: pointer; color: #e9d5ff; }
        .psy-actions button.psy-waiting { opacity: 0.42; cursor: not-allowed; border-color: rgba(148,163,184,0.28); color: #c4b5fd; pointer-events: none; }
        @media (min-width: 520px) {
          .psy-mode-row { min-height: 3.25rem; }
        }
        .psy-actions { display: flex; flex-wrap: wrap; gap: 0.5rem; align-items: center; }
        .psy-actions button { padding: 0.55rem 0.85rem; border-radius: 10px; border: 1px solid rgba(196,181,253,0.5); background: rgba(49,46,129,0.88); color: #faf5ff; cursor: pointer; }
        .psy-actions button.secondary { border-color: rgba(148,163,184,0.35); color: #cbd5e1; background: rgba(15,23,42,0.88); }
        .psy-status { margin: 0; font-size: 0.88rem; line-height: 1.45; color: #ddd6fe; min-height: 4.35em; max-height: 4.35em; overflow: hidden; }
        .psy-canvas { width: 100%; max-width: 100%; height: min(46vw, 400px); min-height: 280px; border-radius: 18px; border: 2px solid rgba(167,139,250,0.45); box-shadow: 0 24px 64px rgba(76,29,149,0.28); background: #120a24; touch-action: manipulation; }
        @media (max-width: 559px) {
          .psy-lenses { padding: 0.45rem 0.6rem; }
          .psy-radio { font-size: 0.78rem; min-height: 44px; }
          .psy-mode-row { height: 6.35rem; min-height: 6.35rem; align-items: flex-start; padding-top: 0.25rem; }
          .psy-mode-inner { min-height: 4.75rem; align-items: flex-start; }
          .psy-canvas { height: min(54vw, 248px); min-height: 200px; }
        }
      `}</style>
    </div>
  );
}