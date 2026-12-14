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

const SLUG = "phantom-read";
const BASE_PENDING = 3;
const SLOT_COUNT = 5;

export type IsolationLevel = "read-committed" | "repeatable-read" | "serializable";

export type ScenarioStep =
  | "idle"
  | "a-open"
  | "a-count-1"
  | "b-insert"
  | "a-count-2"
  | "done";

const STEP_ORDER: ScenarioStep[] = ["idle", "a-open", "a-count-1", "b-insert", "a-count-2", "done"];

export function stepIndex(step: ScenarioStep): number {
  const i = STEP_ORDER.indexOf(step);
  return i < 0 ? 0 : i;
}

function allowsPhantom(iso: IsolationLevel): boolean {
  return iso === "read-committed" || iso === "repeatable-read";
}

function poseForA(step: ScenarioStep, level: IsolationLevel, phantomShown: boolean): string {
  if (phantomShown && allowsPhantom(level) && (step === "a-count-2" || step === "done")) return "shock";
  if (step === "a-count-1" || step === "a-count-2" || step === "a-open") return "count";
  return "idle";
}

function poseForB(step: ScenarioStep, level: IsolationLevel, blocked: boolean): string {
  if (blocked && level === "serializable") return "carry";
  if (step === "b-insert" || (step === "a-count-2" && level !== "serializable")) return "insert";
  if (step === "done" && level !== "serializable") return "insert";
  return "carry";
}

/** Status text is always derived from the same counters shown on the canvas HUD. */
export function derivePhantomStatus(
  level: IsolationLevel,
  step: ScenarioStep,
  count1: number | null,
  count2: number | null,
  phantom: boolean,
  blocked: boolean
): string {
  const iso =
    level === "read-committed"
      ? "READ COMMITTED"
      : level === "repeatable-read"
        ? "REPEATABLE READ"
        : "SERIALIZABLE";
  if (step === "idle") {
    return `${iso} — Tx A will COUNT pending rows twice; Tx B INSERTs mid-flight.`;
  }
  if (step === "a-open") {
    return `${iso} — Tx A BEGIN${level === "repeatable-read" ? " (row snapshots fixed; ANSI still allows phantoms)" : ""}.`;
  }
  if (step === "a-count-1" && count1 != null) {
    return `${iso} — Tx A first COUNT → ${count1} pending rows in range.`;
  }
  if (step === "b-insert") {
    if (blocked) {
      return `${iso} — Tx B INSERT stopped (locks or SSI would block/abort here).`;
    }
    return `${iso} — Tx B INSERT adds 1 pending row on the shelf.`;
  }
  if (step === "a-count-2") {
    if (count2 == null) return `${iso} — Tx A runs second COUNT…`;
    if (phantom) {
      const note =
        level === "repeatable-read"
          ? " (ANSI allows this; Postgres/InnoDB RR often hide it via MVCC snapshots)."
          : "";
      return `${iso} — Tx A second COUNT → ${count2} · phantom row appeared (+1)${note}`;
    }
    if (level === "serializable" && blocked) {
      return `${iso} — Tx B held back; Tx A second COUNT → ${count2} (unchanged).`;
    }
    return `${iso} — Tx A second COUNT → ${count2}.`;
  }
  if (step === "done") {
    const c1 = count1 != null ? String(count1) : "—";
    const c2 = count2 != null ? String(count2) : "—";
    if (allowsPhantom(level)) {
      if (phantom) {
        const note =
          level === "repeatable-read"
            ? " Postgres/InnoDB REPEATABLE READ often suppresses phantoms in practice."
            : "";
        return `${iso} — done: phantom read (${c1} → ${c2}). SERIALIZABLE is what forbids it.${note}`;
      }
      return `${iso} — done: second COUNT (${c1} → ${c2}).`;
    }
    if (level === "serializable") {
      return `${iso} — done: conflicting insert prevented (${c1} = ${c2}); engines block (InnoDB) or abort at commit (Postgres SSI).`;
    }
    return `${iso} — done.`;
  }
  return iso;
}

function nextStep(step: ScenarioStep): ScenarioStep {
  switch (step) {
    case "idle":
      return "a-open";
    case "a-open":
      return "a-count-1";
    case "a-count-1":
      return "b-insert";
    case "b-insert":
      return "a-count-2";
    case "a-count-2":
      return "done";
    case "done":
      return "done";
    default: {
      const _never: never = step;
      return _never;
    }
  }
}

function shelfLayout(w: number, h: number) {
  const gap = 6;
  const panelPad = 8;
  const margin = Math.max(12, w * 0.04);
  const shelfY = h * 0.38;
  const shelfH = h * 0.09;
  const innerW = w - margin * 2;
  const slotW = (innerW - panelPad * 2 - gap * (SLOT_COUNT - 1)) / SLOT_COUNT;
  const rowW = slotW * SLOT_COUNT + gap * (SLOT_COUNT - 1);
  const rowLeft = margin + panelPad + (innerW - panelPad * 2 - rowW) / 2;
  const slots = Array.from({ length: SLOT_COUNT }, (_, i) => ({
    x: rowLeft + i * (slotW + gap) + slotW / 2,
    y: shelfY + shelfH / 2,
    w: slotW,
    h: shelfH * 0.82,
  }));
  const panelLeft = rowLeft - panelPad;
  const panelW = rowW + panelPad * 2;
  return { shelfY, shelfH, slots, panelLeft, panelW, floorY: h * 0.9 };
}

function drawShelf(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  filledSlots: number,
  phantomSlot: number | null,
  phantomPulse: number,
  pack: ArtPack | null
) {
  const { shelfY, shelfH, slots, panelLeft, panelW } = shelfLayout(w, h);
  ctx.fillStyle = "rgba(15,23,42,0.55)";
  ctx.beginPath();
  ctx.roundRect(panelLeft, shelfY - 6, panelW, shelfH + 20, 8);
  ctx.fill();
  ctx.strokeStyle = "rgba(167,139,250,0.35)";
  ctx.lineWidth = 2;
  ctx.stroke();

  const phantomFx = pack ? assetByFile(pack, "fx-phantom-card.webp") : null;

  slots.forEach((slot, i) => {
    const hasCard = i < filledSlots;
    const isPhantom = phantomSlot === i;
    ctx.fillStyle = hasCard ? (isPhantom ? "rgba(251,191,36,0.95)" : "rgba(234,179,8,0.85)") : "rgba(30,41,59,0.9)";
    ctx.beginPath();
    ctx.roundRect(slot.x - slot.w / 2, slot.y - slot.h / 2, slot.w, slot.h, 4);
    ctx.fill();
    ctx.strokeStyle = isPhantom ? "rgba(34,211,238,0.9)" : "rgba(148,163,184,0.4)";
    ctx.lineWidth = isPhantom ? 2.5 : 1;
    ctx.stroke();
    if (hasCard) {
      ctx.fillStyle = "rgba(15,23,42,0.35)";
      ctx.fillRect(slot.x - slot.w / 2 + 4, slot.y - slot.h / 2 + 6, slot.w - 8, 3);
    }
    if (isPhantom && phantomFx) {
      const glow = 0.6 + 0.35 * Math.sin(phantomPulse);
      ctx.globalAlpha = glow;
      const scale =
        (Math.max(slot.w, slot.h) * 1.55) / Math.max(phantomFx.img.width, phantomFx.img.height);
      drawSprite(ctx, phantomFx.img, phantomFx.meta, slot.x, slot.y - slot.h * 0.05, scale);
      ctx.globalAlpha = 1;
    }
  });
}

function drawHud(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  count1: number | null,
  count2: number | null
) {
  const label = `COUNT₁ ${count1 ?? "—"}   COUNT₂ ${count2 ?? "—"}`;
  ctx.font = "bold 13px ui-monospace, monospace";
  const pad = 10;
  const tw = ctx.measureText(label).width + pad * 2;
  const h = 28;
  const left = Math.min(Math.max(8, x), w - tw - 8);
  ctx.fillStyle = "rgba(6,10,24,0.92)";
  ctx.beginPath();
  ctx.roundRect(left, y, tw, h, 6);
  ctx.fill();
  ctx.strokeStyle = "rgba(167,139,250,0.45)";
  ctx.stroke();
  ctx.fillStyle = "#e9d5ff";
  ctx.textAlign = "left";
  ctx.fillText(label, left + pad, y + 19);
  return { left, top: y, right: left + tw, bottom: y + h };
}

function layoutCharacters(w: number, h: number, pack: ArtPack) {
  const aSprite = assetByFile(pack, "curator-a-idle.webp");
  const scale = aSprite ? Math.min((h * 0.42) / aSprite.img.height, (w * 0.22) / aSprite.img.width) : h * 0.001;
  const floorY = h * 0.9;
  const aX = w * 0.22;
  const bX = w * 0.78;
  return { scale, floorY, aX, bX };
}

export default function PhantomReadDemo() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const statusElRef = useRef<HTMLParagraphElement>(null);
  const packRef = useRef<ArtPack | null>(null);
  const pulseRef = useRef(0);
  const [artReady, setArtReady] = useState(false);
  const [level, setLevel] = useState<IsolationLevel>("read-committed");
  const [step, setStep] = useState<ScenarioStep>("idle");
  const levelRef = useRef(level);
  const stepRef = useRef(step);
  const reduced = useReducedMotion() ?? false;

  const [count1, setCount1] = useState<number | null>(null);
  const [count2, setCount2] = useState<number | null>(null);
  const count1Ref = useRef<number | null>(null);
  const count2Ref = useRef<number | null>(null);
  const runTimersRef = useRef<number[]>([]);
  const runEpochRef = useRef(0);

  const clearRunTimers = useCallback(() => {
    for (const id of runTimersRef.current) window.clearTimeout(id);
    runTimersRef.current = [];
  }, []);

  const cancelAutomation = useCallback(() => {
    clearRunTimers();
    runEpochRef.current += 1;
  }, [clearRunTimers]);

  useEffect(() => {
    levelRef.current = level;
  }, [level]);
  useEffect(() => {
    stepRef.current = step;
  }, [step]);
  useEffect(() => {
    count1Ref.current = count1;
  }, [count1]);
  useEffect(() => {
    count2Ref.current = count2;
  }, [count2]);

  const phantomVisible =
    step !== "idle" &&
    step !== "a-open" &&
    (step === "b-insert" || step === "a-count-2" || step === "done") &&
    level !== "serializable";

  const phantomSlot = phantomVisible ? BASE_PENDING : null;

  const filledSlots = (() => {
    if (level === "serializable") return BASE_PENDING;
    if (!phantomVisible) return BASE_PENDING;
    if (step === "b-insert" || step === "a-count-2" || step === "done") return BASE_PENDING + 1;
    return BASE_PENDING;
  })();

  const serialNoInsert = level === "serializable" && filledSlots <= BASE_PENDING;
  const insertBlocked =
    level === "serializable" && (step === "b-insert" || step === "a-count-2" || (step === "done" && serialNoInsert));

  const hudCount2 =
    step === "a-count-2" || step === "done" ? count2 : null;

  const phantomReadHappened =
    allowsPhantom(level) &&
    count1 != null &&
    hudCount2 != null &&
    hudCount2 > count1;

  const commitStep = useCallback((target: ScenarioStep, iso: IsolationLevel, epoch: number) => {
    if (epoch !== runEpochRef.current) return;
    setStep((prev) => {
      if (stepIndex(target) < stepIndex(prev)) return prev;
      if (target === "a-count-1") setCount1(BASE_PENDING);
      if (target === "a-count-2") {
        const c1 = count1Ref.current ?? BASE_PENDING;
        setCount2(iso === "serializable" ? c1 : c1 + 1);
      }
      return target;
    });
  }, []);

  const reset = useCallback(() => {
    cancelAutomation();
    setStep("idle");
    setCount1(null);
    setCount2(null);
  }, [cancelAutomation]);

  const advance = useCallback(() => {
    cancelAutomation();
    setStep((prev) => {
      const target = nextStep(prev);
      if (stepIndex(target) < stepIndex(prev)) return prev;
      if (target === "a-count-1") setCount1(BASE_PENDING);
      if (target === "a-count-2") {
        const c1 = count1Ref.current ?? BASE_PENDING;
        const iso = levelRef.current;
        setCount2(iso === "serializable" ? c1 : c1 + 1);
      }
      return target;
    });
  }, [cancelAutomation]);

  const runScenario = useCallback(() => {
    cancelAutomation();
    const epoch = runEpochRef.current;
    setStep("idle");
    setCount1(null);
    setCount2(null);
    const sequence: ScenarioStep[] = ["a-open", "a-count-1", "b-insert", "a-count-2", "done"];
    const gap = reduced ? 140 : 820;
    sequence.forEach((s, i) => {
      const id = window.setTimeout(() => {
        commitStep(s, levelRef.current, epoch);
      }, gap * (i + 1));
      runTimersRef.current.push(id);
    });
  }, [cancelAutomation, commitStep, reduced]);

  useEffect(() => () => cancelAutomation(), [cancelAutomation]);

  useEffect(() => {
    let cancelled = false;
    loadArtPack(SLUG)
      .then((pack) => {
        if (cancelled) return;
        packRef.current = pack;
        setArtReady(true);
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

    if (!pack?.ready) {
      drawArtSkeleton(ctx, w, h, "#a78bfa");
      reportStageCharacterMetrics(c, null, w, h);
      return;
    }

    const bg = assetByFile(pack, "bg-1-archive.webp");
    if (bg) {
      const scale = Math.max(w / bg.img.width, h / bg.img.height) * 1.02;
      const dw = bg.img.width * scale;
      const dh = bg.img.height * scale;
      ctx.drawImage(bg.img, (w - dw) / 2, h - dh, dw, dh);
    }

    drawShelf(ctx, w, h, filledSlots, phantomSlot, pulseRef.current, pack);

    const { scale, floorY, aX, bX } = layoutCharacters(w, h, pack);
    const aPose = poseForA(step, level, phantomReadHappened);
    const bPose = poseForB(step, level, insertBlocked);
    const aFile = `curator-a-${aPose}.webp`;
    const bFile = `curator-b-${bPose}.webp`;
    const aSpr = assetByFile(pack, aFile) ?? assetByFile(pack, "curator-a-idle.webp");
    const bSpr = assetByFile(pack, bFile) ?? assetByFile(pack, "curator-b-carry.webp");
    let charBounds: SpriteBounds | null = null;
    if (aSpr) {
      drawSprite(ctx, aSpr.img, aSpr.meta, aX, floorY, scale);
      charBounds = spriteBounds(aSpr.img, aSpr.meta, aX, floorY, scale);
    }
    if (bSpr) {
      drawSprite(ctx, bSpr.img, bSpr.meta, bX, floorY, scale);
      const bb = spriteBounds(bSpr.img, bSpr.meta, bX, floorY, scale);
      if (charBounds) {
        charBounds = {
          left: Math.min(charBounds.left, bb.left),
          top: Math.min(charBounds.top, bb.top),
          right: Math.max(charBounds.right, bb.right),
          bottom: Math.max(charBounds.bottom, bb.bottom),
        };
      } else charBounds = bb;
    }

    if (insertBlocked) {
      const lock = assetByFile(pack, "fx-serial-lock.webp");
      if (lock) {
        const ls = (h * 0.16) / lock.img.height;
        drawSprite(ctx, lock.img, lock.meta, bX - scale * 42, floorY - h * 0.56, ls);
      }
    }

    const hudTop = Math.max(8, h * 0.06);
    drawHud(ctx, w * 0.5 - 80, hudTop, w, count1, hudCount2);

    reportStageCharacterMetrics(c, charBounds, w, h);

    const statusNow = derivePhantomStatus(
      level,
      step,
      count1,
      hudCount2,
      phantomReadHappened,
      insertBlocked
    );
    if (statusElRef.current) statusElRef.current.textContent = statusNow;

    c.dataset.dtPrIsolation = level;
    c.dataset.dtPrStep = step;
    c.dataset.dtPrCount1 = count1 == null ? "" : String(count1);
    c.dataset.dtPrCount2 = hudCount2 == null ? "" : String(hudCount2);
    c.dataset.dtPrPhantom = phantomReadHappened ? "1" : "0";
    c.dataset.dtPrBlocked = insertBlocked ? "1" : "0";
    c.dataset.dtPrStatus = statusNow;
    c.dataset.dtPrFilled = String(filledSlots);
  }, [
    artReady,
    count1,
    count2,
    hudCount2,
    filledSlots,
    insertBlocked,
    level,
    phantomReadHappened,
    phantomSlot,
    step,
  ]);

  useEffect(() => {
    const c = canvasRef.current;
    if (!c) return;
    const resize = () => {
      const r = c.getBoundingClientRect();
      if (r.width < 2) return;
      const dpr = getCanvasDpr();
      c.width = Math.round(r.width * dpr);
      c.height = Math.round(r.height * dpr);
      paint();
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(c);
    let raf = 0;
    const tick = () => {
      pulseRef.current += reduced ? 0.02 : 0.07;
      paint();
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
    };
  }, [paint, reduced]);

  return (
    <div className="dt-demo-root pr" ref={wrapRef}>
      <div className="pr-controls" role="group" aria-label="Transaction isolation simulation">
        <fieldset className="pr-modes">
          <legend className="pr-legend">Isolation level</legend>
          <label className="pr-radio">
            <input
              type="radio"
              name="pr-level"
              checked={level === "read-committed"}
              onChange={() => {
                setLevel("read-committed");
                reset();
              }}
            />
            READ COMMITTED — sees committed inserts mid-transaction
          </label>
          <label className="pr-radio">
            <input
              type="radio"
              name="pr-level"
              checked={level === "repeatable-read"}
              onChange={() => {
                setLevel("repeatable-read");
                reset();
              }}
            />
            REPEATABLE READ — ANSI still allows phantoms (Postgres/InnoDB often hide them)
          </label>
          <label className="pr-radio">
            <input
              type="radio"
              name="pr-level"
              checked={level === "serializable"}
              onChange={() => {
                setLevel("serializable");
                reset();
              }}
            />
            SERIALIZABLE — conflicting insert blocked or aborted (engine-dependent)
          </label>
        </fieldset>
        <div className="pr-actions">
          <button type="button" onClick={advance}>
            Step scenario
          </button>
          <button type="button" onClick={runScenario}>
            Run full scenario
          </button>
          <button type="button" className="secondary" onClick={reset}>
            Reset
          </button>
        </div>
      </div>
      <p className="pr-status" ref={statusElRef} aria-live="polite" />
      <canvas ref={canvasRef} className="pr-canvas" aria-label="Phantom read transaction simulation" />
      <style>{demoChromeCss}{`
        .pr { display: flex; flex-direction: column; gap: 0.55rem; --demo-accent: #a78bfa; }
        .pr-controls { padding: 0.75rem 1rem; border-radius: 14px; background: rgba(8,6,20,0.78); border: 1px solid rgba(167,139,250,0.35); display: flex; flex-direction: column; gap: 0.65rem; }
        .pr-modes { margin: 0; padding: 0.55rem 0.65rem 0.7rem; border: 1px dashed rgba(148,163,184,0.35); border-radius: 10px; }
        .pr-legend { font-size: 0.82rem; color: #94a3b8; padding: 0 0.2rem; }
        .pr-radio { display: flex; align-items: center; gap: 0.45rem; min-height: 44px; font-size: 0.86rem; cursor: pointer; color: #e2e8f0; }
        .pr-actions { display: flex; flex-wrap: wrap; gap: 0.5rem; }
        .pr-actions button { flex: 1 1 auto; min-height: 44px; padding: 0.55rem 0.85rem; border-radius: 10px; border: 1px solid rgba(167,139,250,0.45); background: rgba(15,23,42,0.85); color: #f5f3ff; cursor: pointer; }
        .pr-actions button.secondary { border-color: rgba(148,163,184,0.35); color: #cbd5e1; }
        .pr-status { margin: 0; font-size: 0.86rem; line-height: 1.45; color: #cbd5e1; min-height: calc(2 * 1.45em); }
        .pr-canvas { width: 100%; max-width: 100%; height: min(46vw, 400px); min-height: 280px; border-radius: 18px; border: 2px solid rgba(167,139,250,0.4); box-shadow: 0 24px 64px rgba(76,29,149,0.28); background: #0c0618; touch-action: manipulation; }
        @media (max-width: 559px) {
          .pr { gap: 0.4rem; }
          .pr-controls { padding: 0.5rem 0.65rem; gap: 0.45rem; }
          .pr-radio { font-size: 0.8rem; }
          .pr-status { font-size: 0.8rem; min-height: calc(3 * 1.45em); }
          .pr-canvas { height: min(58vw, 268px); min-height: 220px; }
        }
        @media (min-width: 390px) and (max-width: 559px) {
          .pr-status { min-height: calc(2 * 1.45em); }
        }
      `}</style>
    </div>
  );
}