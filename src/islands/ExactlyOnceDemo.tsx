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

const SLUG = "exactly-once";
const CHARGE_CENTS = 1000;
type DeliveryMode = "at-most-once" | "at-least-once" | "exactly-once";
type WorkerPose = "idle" | "send" | "dup" | "shield";

type PacketKind = "deliver" | "dup" | "lost" | "deduped";

type PacketFx = {
  t: number;
  kind: PacketKind;
  eventId: number;
  settled: boolean;
};

type SimState = {
  pose: WorkerPose;
  poseHold: number;
  packets: PacketFx[];
  pulse: number;
};

function settleThreshold(kind: PacketKind) {
  if (kind === "lost") return 0.78;
  if (kind === "deduped") return 0.96;
  return 0.92;
}

function drawBackdrop(ctx: CanvasRenderingContext2D, pack: ArtPack, ww: number, hh: number) {
  const bg = assetByFile(pack, "bg-1-pipeline.webp");
  if (!bg) return;
  const scale = Math.max(ww / bg.img.width, hh / bg.img.height) * 1.03;
  const dw = bg.img.width * scale;
  const dh = bg.img.height * scale;
  ctx.drawImage(bg.img, (ww - dw) / 2, hh - dh, dw, dh);
}

function layoutLedger(ww: number, hh: number, hudTop: number) {
  const narrow = ww < 520;
  if (narrow) {
    const w = Math.min(122, ww * 0.34);
    const h = 86;
    return { x: 10, y: hh - h - 10, w, h, compact: true };
  }
  const w = Math.min(148, ww * 0.28);
  const h = 112;
  return { x: ww - w - 14, y: hudTop + 6, w, h, compact: false };
}

function drawLedgerPanel(
  ctx: CanvasRenderingContext2D,
  box: { x: number; y: number; w: number; h: number; compact: boolean },
  ledgerCents: number,
  applied: number,
  lost: number,
  dupBlocked: number
) {
  const { x, y, w, h, compact } = box;
  ctx.save();
  ctx.fillStyle = "rgba(6,14,26,0.9)";
  ctx.strokeStyle = "rgba(45,212,191,0.45)";
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, compact ? 8 : 10);
  ctx.fill();
  ctx.stroke();
  const labelSize = compact ? 9 : 11;
  const moneySize = compact ? 17 : 22;
  const rowSize = compact ? 9 : 11;
  ctx.fillStyle = "#94a3b8";
  ctx.font = `600 ${labelSize}px ui-monospace, monospace`;
  ctx.textAlign = "left";
  ctx.fillText("LEDGER", x + 10, y + (compact ? 16 : 20));
  ctx.fillStyle = "#ecfdf5";
  ctx.font = `bold ${moneySize}px ui-monospace, monospace`;
  ctx.fillText(`$${(ledgerCents / 100).toFixed(2)}`, x + 10, y + (compact ? 34 : 46));
  ctx.fillStyle = "#cbd5e1";
  ctx.font = `${rowSize}px ui-monospace, monospace`;
  const row1 = y + (compact ? 50 : 66);
  const row2 = y + (compact ? 62 : 82);
  const row3 = y + (compact ? 74 : 98);
  ctx.fillText(`Applied: ${applied}`, x + 10, row1);
  ctx.fillText(`Lost: ${lost}`, x + 10, row2);
  if (!compact) {
    ctx.fillText(`Deduped: ${dupBlocked}`, x + 10, row3);
  } else {
    ctx.fillText(`Dedup: ${dupBlocked}`, x + 10, row3);
  }
  ctx.restore();
}

function drawBrokerGlow(ctx: CanvasRenderingContext2D, cx: number, cy: number, pulse: number, reduced: boolean) {
  const r = 38 + (reduced ? 0 : Math.sin(pulse) * 4);
  ctx.save();
  const g = ctx.createRadialGradient(cx, cy, 4, cx, cy, r);
  g.addColorStop(0, "rgba(251,191,36,0.55)");
  g.addColorStop(1, "rgba(45,212,191,0)");
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawPacketTrail(
  ctx: CanvasRenderingContext2D,
  pack: ArtPack,
  fromX: number,
  toX: number,
  midY: number,
  progress: number,
  kind: PacketKind,
  scale: number
) {
  const t = Math.max(0, Math.min(1, progress));
  const x = fromX + (toX - fromX) * t;
  const file =
    kind === "dup"
      ? "fx-dup-stack.webp"
      : kind === "lost"
        ? "fx-lost.webp"
        : kind === "deduped"
          ? "fx-dedupe-shield.webp"
          : "fx-envelope.webp";
  const fx = assetByFile(pack, file);
  if (!fx) return;
  const alpha = kind === "lost" ? 1 - t * 0.85 : 0.95;
  ctx.save();
  ctx.globalAlpha = alpha;
  drawSprite(ctx, fx.img, fx.meta, x, midY, scale * 0.55);
  ctx.restore();
}

function layoutWorker(pack: ArtPack, ww: number, hh: number) {
  const idle = assetByFile(pack, "worker-idle.webp");
  const hudTop = 8;
  const floorY = hh * 0.82;
  let scale = idle ? (hh * 0.42) / idle.img.height : 0.45;
  const workerX = ww * 0.18;
  if (idle) {
    for (let i = 0; i < 8; i++) {
      const b = spriteBounds(idle.img, idle.meta, workerX, floorY, scale);
      if (b.right < ww * 0.42 && b.top >= hudTop + 4 && b.bottom <= hh - 8) break;
      scale *= 0.94;
    }
  }
  return { workerX, floorY, scale, brokerX: ww * 0.52, brokerY: hh * 0.48, hudTop };
}

export default function ExactlyOnceDemo() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const reduced = useReducedMotion() ?? false;
  const [mode, setMode] = useState<DeliveryMode>("at-least-once");
  const [ledgerCents, setLedgerCents] = useState(0);
  const [applied, setApplied] = useState(0);
  const [lost, setLost] = useState(0);
  const [dupBlocked, setDupBlocked] = useState(0);
  const [inFlight, setInFlight] = useState(0);
  const [sendSeq, setSendSeq] = useState(0);
  const [status, setStatus] = useState(
    "At-least-once retries keep delivering until ACK — watch duplicates inflate the ledger."
  );
  const [artReady, setArtReady] = useState(false);
  const packRef = useRef<ArtPack | null>(null);
  const sim = useRef<SimState>({ pose: "idle", poseHold: 0, packets: [], pulse: 0 });
  const seenKeys = useRef<Set<string>>(new Set());
  const statusEventRef = useRef(0);
  const modeRef = useRef(mode);
  modeRef.current = mode;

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

  const idleStatus = useCallback((m: DeliveryMode) => {
    if (m === "at-most-once") {
      return "At-most-once fires and forgets — no retry, so some events vanish on the wire.";
    }
    if (m === "exactly-once") {
      return "Exactly-once dedupes retries with idempotent handlers before touching state.";
    }
    return "At-least-once retries keep delivering until ACK — watch duplicates inflate the ledger.";
  }, []);

  const resetSim = useCallback(() => {
    setLedgerCents(0);
    setApplied(0);
    setLost(0);
    setDupBlocked(0);
    setInFlight(0);
    setSendSeq(0);
    seenKeys.current.clear();
    statusEventRef.current = 0;
    sim.current = { pose: "idle", poseHold: 0, packets: [], pulse: 0 };
    setStatus(idleStatus(mode));
  }, [mode, idleStatus]);

  useEffect(() => {
    resetSim();
  }, [mode, resetSim]);

  const settlePacket = useCallback((pkt: PacketFx) => {
    const m = modeRef.current;
    const id = pkt.eventId;

    const setArrivalStatus = (message: string) => {
      if (id < statusEventRef.current) return;
      statusEventRef.current = id;
      setStatus(message);
    };

    if (pkt.kind === "deliver") {
      setLedgerCents((c) => c + CHARGE_CENTS);
      setApplied((n) => n + 1);
      if (m === "at-least-once") {
        setArrivalStatus(`First delivery of event ${id} reached the consumer (+$${(CHARGE_CENTS / 100).toFixed(0)}).`);
      } else if (m === "at-most-once") {
        setArrivalStatus(`Event ${id} charged once ($${(CHARGE_CENTS / 100).toFixed(0)}).`);
      } else {
        setArrivalStatus(`Event ${id} applied once (+$${(CHARGE_CENTS / 100).toFixed(0)}).`);
      }
      return;
    }
    if (pkt.kind === "dup") {
      setLedgerCents((c) => c + CHARGE_CENTS);
      setApplied((n) => n + 1);
      setArrivalStatus(`Retry redelivered event ${id} — handler ran twice (+$${((CHARGE_CENTS * 2) / 100).toFixed(0)} total).`);
      return;
    }
    if (pkt.kind === "lost") {
      setLost((n) => n + 1);
      setArrivalStatus(`Event ${id} never reached the consumer — no retry, no charge.`);
      return;
    }
    if (pkt.kind === "deduped") {
      setDupBlocked((n) => n + 1);
      if (m === "exactly-once") {
        setArrivalStatus(`Retry for event ${id} hit the idempotency store — ledger unchanged.`);
      } else {
        setArrivalStatus(`Duplicate ${id} absorbed.`);
      }
    }
  }, []);

  const publishEvent = useCallback(() => {
    const next = sendSeq + 1;
    setSendSeq(next);
    const key = `pay-${next}`;
    const s = sim.current;

    s.pose = "send";
    s.poseHold = 24;
    setStatus(`Event ${next} in flight toward the broker…`);

    if (mode === "at-most-once") {
      if (next % 2 === 0) {
        s.packets.push({ t: 0, kind: "lost", eventId: next, settled: false });
      } else {
        s.packets.push({ t: 0, kind: "deliver", eventId: next, settled: false });
      }
      setInFlight((n) => n + 1);
      return;
    }

    if (mode === "at-least-once") {
      s.packets.push({ t: 0, kind: "deliver", eventId: next, settled: false });
      s.packets.push({ t: -0.16, kind: "dup", eventId: next, settled: false });
      s.poseHold = 30;
      setInFlight((n) => n + 2);
      return;
    }

    if (seenKeys.current.has(key)) {
      s.packets.push({ t: 0, kind: "deduped", eventId: next, settled: false });
      s.pose = "shield";
      s.poseHold = 30;
      setInFlight((n) => n + 1);
      return;
    }
    seenKeys.current.add(key);
    s.packets.push({ t: 0, kind: "deliver", eventId: next, settled: false });
    s.packets.push({ t: -0.14, kind: "deduped", eventId: next, settled: false });
    setInFlight((n) => n + 2);
    s.pose = "shield";
    s.poseHold = 34;
  }, [mode, sendSeq]);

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
      drawArtSkeleton(ctx, w, h, "#2dd4bf");
      reportStageCharacterMetrics(c, null, w, h);
      return;
    }

    const s = sim.current;
    drawBackdrop(ctx, pack, w, h);
    const layout = layoutWorker(pack, w, h);
    drawBrokerGlow(ctx, layout.brokerX, layout.brokerY, s.pulse, reduced);

    const ledgerBox = layoutLedger(w, h, layout.hudTop);
    drawLedgerPanel(ctx, ledgerBox, ledgerCents, applied, lost, dupBlocked);

    const midY = layout.brokerY;
    const fromX = layout.workerX + 40;
    const toX = layout.brokerX;
    for (const pkt of s.packets) {
      drawPacketTrail(ctx, pack, fromX, toX, midY, pkt.t, pkt.kind, layout.scale);
    }

    const poseFile = `worker-${s.pose === "idle" ? "idle" : s.pose}.webp`;
    const sprite = assetByFile(pack, poseFile) ?? assetByFile(pack, "worker-idle.webp");
    let charBounds: SpriteBounds | null = null;
    if (sprite) {
      drawSprite(ctx, sprite.img, sprite.meta, layout.workerX, layout.floorY, layout.scale);
      charBounds = spriteBounds(sprite.img, sprite.meta, layout.workerX, layout.floorY, layout.scale);
    }

    reportStageCharacterMetrics(c, charBounds, w, h);
    c.dataset.dtEoMode = mode;
    c.dataset.dtEoLedger = String(ledgerCents);
    c.dataset.dtEoPose = s.pose;
    c.dataset.dtEoApplied = String(applied);
    c.dataset.dtEoLost = String(lost);
    c.dataset.dtEoDupBlocked = String(dupBlocked);
    c.dataset.dtEoInFlight = String(inFlight);
  }, [artReady, ledgerCents, applied, lost, dupBlocked, inFlight, mode, reduced]);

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
      const s = sim.current;
      s.pulse += reduced ? 0 : 0.05;
      const step = reduced ? 0.08 : 0.018;

      if (s.poseHold > 0) {
        s.poseHold -= 1;
        if (s.poseHold === 0) {
          const hasDup = s.packets.some((p) => !p.settled && (p.kind === "dup" || p.kind === "deduped"));
          if (hasDup) {
            s.pose = s.packets.some((p) => !p.settled && p.kind === "dup") ? "dup" : "shield";
          } else if (s.pose === "send" && s.packets.length === 0) {
            s.pose = modeRef.current === "exactly-once" ? "shield" : "idle";
          } else if (s.pose === "send") {
            s.pose = "idle";
          }
        }
      }

      for (const pkt of s.packets) {
        const pace =
          pkt.kind === "dup" || pkt.kind === "deduped" ? step * 0.74 : step;
        pkt.t += pkt.settled ? step * 1.1 : pace;
        if (!pkt.settled && pkt.t >= settleThreshold(pkt.kind)) {
          pkt.settled = true;
          settlePacket(pkt);
          if (pkt.kind === "dup") {
            s.pose = "dup";
            s.poseHold = 28;
          } else if (pkt.kind === "deduped") {
            s.pose = "shield";
            s.poseHold = 24;
          }
        }
      }

      const flying = s.packets.filter((p) => !p.settled).length;
      setInFlight((prev) => (prev === flying ? prev : flying));

      s.packets = s.packets.filter((p) => p.t < 1.08);

      paint();
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
    };
  }, [paint, reduced, artReady, settlePacket]);

  return (
    <div className="dt-demo-root eo" ref={wrapRef}>
      <div className="eo-controls" role="group" aria-label="Message delivery semantics">
        <fieldset className="eo-modes">
          <legend className="eo-legend">Delivery guarantee</legend>
          <label className="eo-radio">
            <input
              type="radio"
              name="eo-mode"
              checked={mode === "at-most-once"}
              onChange={() => setMode("at-most-once")}
            />
            At-most-once — no retries (may lose)
          </label>
          <label className="eo-radio">
            <input
              type="radio"
              name="eo-mode"
              checked={mode === "at-least-once"}
              onChange={() => setMode("at-least-once")}
            />
            At-least-once — retry until ACK (may duplicate)
          </label>
          <label className="eo-radio">
            <input
              type="radio"
              name="eo-mode"
              checked={mode === "exactly-once"}
              onChange={() => setMode("exactly-once")}
            />
            Exactly-once — dedupe + idempotent apply
          </label>
        </fieldset>
        <div className="eo-actions">
          <button type="button" onClick={publishEvent}>
            Publish payment event
          </button>
          <button type="button" className="secondary" onClick={resetSim}>
            Reset ledger
          </button>
        </div>
      </div>
      <p className="eo-status" aria-live="polite">
        {status}
      </p>
      <canvas ref={canvasRef} className="eo-canvas" aria-label="Exactly-once delivery simulation" />
      <style>{demoChromeCss}{`
        .eo { display: flex; flex-direction: column; gap: 0.55rem; --demo-accent: #2dd4bf; }
        .eo-controls { padding: 0.75rem 1rem; border-radius: 14px; background: rgba(2,8,18,0.72); border: 1px solid rgba(45,212,191,0.28); display: flex; flex-direction: column; gap: 0.65rem; }
        .eo-modes { margin: 0; padding: 0.55rem 0.65rem 0.7rem; border: 1px dashed rgba(148,163,184,0.35); border-radius: 10px; }
        .eo-legend { font-size: 0.82rem; color: #94a3b8; padding: 0 0.2rem; }
        .eo-radio { display: flex; align-items: center; gap: 0.45rem; min-height: 44px; font-size: 0.88rem; cursor: pointer; color: #e2e8f0; }
        .eo-actions { display: flex; flex-wrap: wrap; gap: 0.5rem; }
        .eo-actions button { flex: 1 1 auto; min-height: 44px; padding: 0.55rem 0.85rem; border-radius: 10px; border: 1px solid rgba(45,212,191,0.45); background: rgba(15,23,42,0.85); color: #ecfdf5; cursor: pointer; }
        .eo-actions button.secondary { border-color: rgba(148,163,184,0.35); color: #cbd5e1; }
        .eo-status { margin: 0; font-size: 0.88rem; line-height: 1.45; color: #cbd5e1; min-height: 2.6em; }
        .eo-canvas { width: 100%; max-width: 100%; height: min(46vw, 400px); min-height: 280px; border-radius: 18px; border: 2px solid rgba(45,212,191,0.4); box-shadow: 0 24px 64px rgba(15,118,110,0.28); background: #020617; touch-action: manipulation; }
        @media (max-width: 559px) {
          .eo { gap: 0.4rem; }
          .eo-controls { padding: 0.5rem 0.65rem; gap: 0.45rem; }
          .eo-radio { font-size: 0.82rem; }
          .eo-status { min-height: 2em; font-size: 0.82rem; }
          .eo-canvas { height: min(58vw, 268px); min-height: 220px; }
        }
      `}</style>
    </div>
  );
}