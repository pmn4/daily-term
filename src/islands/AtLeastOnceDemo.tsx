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

const SLUG = "at-least-once";
const ORDER_UNITS = 1;

type HandlerMode = "naive" | "idempotent";
type WorkerPose = "idle" | "send" | "dup" | "shield";
type PacketKind = "deliver" | "dup" | "ack-lost" | "skipped";

export type AloOutcome = "applied-once" | "double-applied" | "deduped-retry";

type PacketFx = {
  t: number;
  kind: PacketKind;
  eventId: number;
  settled: boolean;
};

type EventTrack = {
  eventId: number;
  expected: number;
  settled: number;
  deliver: boolean;
  dup: boolean;
  skipped: boolean;
};

type SimState = {
  pose: WorkerPose;
  poseHold: number;
  packets: PacketFx[];
  pulse: number;
  ackMarkers: { x: number; y: number; life: number }[];
};

function orderLabel(eventId: number) {
  return `order-${eventId}`;
}

function idleHint(h: HandlerMode) {
  if (h === "naive") {
    return "Naive handler: every redelivery increments the counter.";
  }
  return "Idempotent handler: same message id is applied once, retries are skipped.";
}

export function classifyAloOutcome(track: EventTrack, handler: HandlerMode): AloOutcome | null {
  if (track.settled < track.expected) return null;
  if (handler === "naive" && track.deliver && track.dup) return "double-applied";
  if (handler === "idempotent" && track.deliver && track.dup && track.skipped) return "deduped-retry";
  if (track.deliver) return "applied-once";
  return null;
}

function lastEventClause(outcome: AloOutcome, eventId: number) {
  const id = orderLabel(eventId);
  switch (outcome) {
    case "applied-once":
      return `Last: ${id} processed once (${ORDER_UNITS} unit on counter)`;
    case "double-applied":
      return `Last: ${id} retry duplicated the counter (+${ORDER_UNITS * 2} total)`;
    case "deduped-retry":
      return `Last: ${id} applied once, retry skipped by dedupe key`;
    default: {
      const _never: never = outcome;
      return _never;
    }
  }
}

/** Status mirrors ledger HUD and canvas counters — the gate reads the same fields. */
export function deriveAloStatus(
  handler: HandlerMode,
  counter: number,
  brokerSends: number,
  applied: number,
  skipped: number,
  inFlight: number,
  sendSeq: number,
  lastClause: string | null
) {
  const core = `Counter ${counter} · Broker sends ${brokerSends} · Applied ${applied} · Skipped ${skipped}`;
  if (sendSeq === 0 && inFlight === 0) return `${core} — ${idleHint(handler)}`;
  if (inFlight > 0) return `${core} · ${inFlight} in flight`;
  if (lastClause) return `${core} — ${lastClause}`;
  return core;
}

function rectsOverlap(
  a: { left: number; top: number; right: number; bottom: number },
  b: { left: number; top: number; right: number; bottom: number },
  pad = 4
) {
  return (
    a.left < b.right + pad &&
    a.right > b.left - pad &&
    a.top < b.bottom + pad &&
    a.bottom > b.top - pad
  );
}

function drawBackdrop(ctx: CanvasRenderingContext2D, pack: ArtPack, ww: number, hh: number) {
  const bg = assetByFile(pack, "bg-1-pipeline.webp");
  if (!bg) return;
  const scale = Math.max(ww / bg.img.width, hh / bg.img.height) * 1.03;
  const dw = bg.img.width * scale;
  const dh = bg.img.height * scale;
  ctx.drawImage(bg.img, (ww - dw) / 2, hh - dh, dw, dh);
}

type CounterBox = { x: number; y: number; w: number; h: number; compact: boolean };

function layoutCounter(ww: number, hh: number, hudTop: number): CounterBox {
  const narrow = ww < 520;
  if (narrow) {
    const w = Math.min(116, Math.max(100, ww * 0.34));
    const h = 82;
    return { x: ww - w - 6, y: hh - h - 6, w, h, compact: true };
  }
  const w = Math.min(148, ww * 0.28);
  const h = 112;
  return { x: ww - w - 14, y: hudTop + 6, w, h, compact: false };
}

function drawCounterPanel(
  ctx: CanvasRenderingContext2D,
  box: CounterBox,
  counter: number,
  applied: number,
  skipped: number,
  brokerSends: number
) {
  const { x, y, w, h, compact } = box;
  ctx.save();
  ctx.fillStyle = "rgba(6,14,26,0.92)";
  ctx.strokeStyle = "rgba(251,146,60,0.5)";
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, compact ? 8 : 10);
  ctx.fill();
  ctx.stroke();
  const labelSize = compact ? 9 : 11;
  const moneySize = compact ? 18 : 24;
  const rowSize = compact ? 9 : 11;
  ctx.fillStyle = "#94a3b8";
  ctx.font = `600 ${labelSize}px ui-monospace, monospace`;
  ctx.textAlign = "left";
  ctx.fillText("COUNTER", x + 8, y + (compact ? 14 : 20));
  ctx.fillStyle = "#fff7ed";
  ctx.font = `bold ${moneySize}px ui-monospace, monospace`;
  ctx.fillText(String(counter), x + 8, y + (compact ? 32 : 46));
  ctx.fillStyle = "#cbd5e1";
  ctx.font = `${rowSize}px ui-monospace, monospace`;
  const row1 = y + (compact ? 48 : 66);
  const row2 = y + (compact ? 60 : 82);
  const row3 = y + (compact ? 72 : 98);
  ctx.fillText(`Applied: ${applied}`, x + 8, row1);
  ctx.fillText(`Skipped: ${skipped}`, x + 8, row2);
  ctx.fillText(compact ? `Sends: ${brokerSends}` : `Broker sends: ${brokerSends}`, x + 8, row3);
  ctx.restore();
}

function drawBrokerGlow(ctx: CanvasRenderingContext2D, cx: number, cy: number, pulse: number, reduced: boolean) {
  const r = 34 + (reduced ? 0 : Math.sin(pulse) * 4);
  ctx.save();
  const g = ctx.createRadialGradient(cx, cy, 4, cx, cy, r);
  g.addColorStop(0, "rgba(251,146,60,0.55)");
  g.addColorStop(1, "rgba(251,113,133,0)");
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function settleThreshold(kind: PacketKind) {
  if (kind === "ack-lost") return 0.72;
  if (kind === "skipped") return 0.95;
  return 0.9;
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
      : kind === "ack-lost"
        ? "fx-lost.webp"
        : kind === "skipped"
          ? "fx-dedupe-shield.webp"
          : "fx-envelope.webp";
  const fx = assetByFile(pack, file);
  if (!fx) return;
  const alpha = kind === "ack-lost" ? 1 - t * 0.85 : 0.95;
  ctx.save();
  ctx.globalAlpha = alpha;
  drawSprite(ctx, fx.img, fx.meta, x, midY, scale * 0.5);
  ctx.restore();
}

/** Label sits above the packet lane so it never stacks on in-flight envelopes. */
function ackLabelLift(scale: number) {
  return Math.max(34, scale * 58);
}

function drawAckLostMarker(ctx: CanvasRenderingContext2D, marker: { x: number; y: number; life: number }) {
  const alpha = Math.max(0, Math.min(1, marker.life));
  if (alpha <= 0.02) return;
  const label = "ACK lost";
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.font = "bold 10px ui-monospace, monospace";
  ctx.textAlign = "center";
  const textY = marker.y;
  const tw = ctx.measureText(label).width;
  const padX = 6;
  const padY = 4;
  const pillW = tw + padX * 2;
  const pillH = 16;
  const pillLeft = marker.x - pillW / 2;
  const pillTop = textY - pillH + 2;
  ctx.fillStyle = "rgba(6,14,26,0.88)";
  ctx.strokeStyle = "rgba(251,113,133,0.45)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.roundRect(pillLeft, pillTop, pillW, pillH, 4);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = "#fb7185";
  ctx.fillText(label, marker.x, textY);
  ctx.restore();
}

function layoutStage(pack: ArtPack, ww: number, hh: number, counterBox: CounterBox) {
  const idle = assetByFile(pack, "worker-idle.webp");
  const narrow = ww < 520;
  const hudTop = 8;
  const floorY = hh * (narrow ? 0.84 : 0.82);
  let scale = idle ? (hh * (narrow ? 0.32 : 0.42)) / idle.img.height : 0.4;
  const workerX = ww * (narrow ? 0.2 : 0.22);
  const brokerX = ww * (narrow ? 0.78 : 0.74);
  const brokerY = hh * (narrow ? 0.44 : 0.48);

  if (idle) {
    for (let i = 0; i < 10; i++) {
      const b = spriteBounds(idle.img, idle.meta, workerX, floorY, scale);
      const minLeft = narrow ? ww * 0.04 : ww * 0.06;
      const counterRect = {
        left: counterBox.x,
        top: counterBox.y,
        right: counterBox.x + counterBox.w,
        bottom: counterBox.y + counterBox.h,
      };
      const ok =
        b.left >= minLeft &&
        b.right < counterBox.x - 8 &&
        b.top >= hudTop + 2 &&
        b.bottom <= hh - 6 &&
        !rectsOverlap(b, counterRect, 8);
      if (ok) break;
      scale *= 0.93;
    }
  }
  return { workerX, floorY, scale, brokerX, brokerY, hudTop };
}

export default function AtLeastOnceDemo() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const statusElRef = useRef<HTMLParagraphElement>(null);
  const reduced = useReducedMotion() ?? false;
  const [handler, setHandler] = useState<HandlerMode>("naive");
  const [counter, setCounter] = useState(0);
  const [brokerSends, setBrokerSends] = useState(0);
  const [applied, setApplied] = useState(0);
  const [skipped, setSkipped] = useState(0);
  const [inFlight, setInFlight] = useState(0);
  const [sendSeq, setSendSeq] = useState(0);
  const [artReady, setArtReady] = useState(false);
  const packRef = useRef<ArtPack | null>(null);
  const sim = useRef<SimState>({ pose: "idle", poseHold: 0, packets: [], pulse: 0, ackMarkers: [] });
  const seenIds = useRef<Set<string>>(new Set());
  const eventTracks = useRef<Map<number, EventTrack>>(new Map());
  const lastEventRef = useRef<{ eventId: number; outcome: AloOutcome } | null>(null);
  const hudRef = useRef({ counter: 0, brokerSends: 0, applied: 0, skipped: 0, sendSeq: 0 });
  const handlerRef = useRef(handler);
  handlerRef.current = handler;

  const syncHud = useCallback(() => {
    const h = hudRef.current;
    setCounter(h.counter);
    setBrokerSends(h.brokerSends);
    setApplied(h.applied);
    setSkipped(h.skipped);
    setSendSeq(h.sendSeq);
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

  const resetSim = useCallback(() => {
    hudRef.current = { counter: 0, brokerSends: 0, applied: 0, skipped: 0, sendSeq: 0 };
    syncHud();
    setInFlight(0);
    seenIds.current.clear();
    eventTracks.current.clear();
    lastEventRef.current = null;
    sim.current = { pose: "idle", poseHold: 0, packets: [], pulse: 0, ackMarkers: [] };
  }, [syncHud]);

  useEffect(() => {
    resetSim();
  }, [handler, resetSim]);

  const finishEventIfReady = useCallback((eventId: number) => {
    const track = eventTracks.current.get(eventId);
    if (!track) return;
    const outcome = classifyAloOutcome(track, handlerRef.current);
    if (!outcome) return;
    const prev = lastEventRef.current;
    if (!prev || eventId >= prev.eventId) {
      lastEventRef.current = { eventId, outcome };
    }
  }, []);

  type PacketLayout = { fromX: number; toX: number; midY: number; ackLabelLift?: number };

  const settlePacket = useCallback(
    (pkt: PacketFx, layout: PacketLayout) => {
      const h = hudRef.current;
      const track = eventTracks.current.get(pkt.eventId);
      if (track && (pkt.kind === "deliver" || pkt.kind === "dup")) {
        track.settled += 1;
        if (pkt.kind === "deliver") track.deliver = true;
        if (pkt.kind === "dup") track.dup = true;
      }

      if (pkt.kind === "deliver") {
        const key = orderLabel(pkt.eventId);
        if (handlerRef.current === "idempotent" && seenIds.current.has(key)) {
          h.skipped += 1;
          if (track) track.skipped = true;
        } else {
          h.applied += 1;
          h.counter += ORDER_UNITS;
          if (handlerRef.current === "idempotent") seenIds.current.add(key);
        }
      } else if (pkt.kind === "dup") {
        const key = orderLabel(pkt.eventId);
        if (handlerRef.current === "naive") {
          h.applied += 1;
          h.counter += ORDER_UNITS;
        } else {
          h.skipped += 1;
          if (track) track.skipped = true;
          if (!seenIds.current.has(key)) seenIds.current.add(key);
        }
      } else if (pkt.kind === "skipped") {
        h.skipped += 1;
        if (track) track.skipped = true;
      } else if (pkt.kind === "ack-lost") {
        const t = settleThreshold("ack-lost");
        const x = layout.fromX + (layout.toX - layout.fromX) * t;
        const lift = layout.ackLabelLift ?? ackLabelLift(0.35);
        sim.current.ackMarkers.push({ x, y: layout.midY - lift, life: 1 });
      }
      syncHud();
      finishEventIfReady(pkt.eventId);
    },
    [syncHud, finishEventIfReady]
  );

  const sendOrderEvent = useCallback(() => {
    const next = hudRef.current.sendSeq + 1;
    hudRef.current.sendSeq = next;
    hudRef.current.brokerSends += 2;
    syncHud();
    const key = orderLabel(next);
    const s = sim.current;

    s.pose = "send";
    s.poseHold = 26;
    s.packets.push({ t: 0, kind: "deliver", eventId: next, settled: false });
    s.packets.push({ t: -0.12, kind: "ack-lost", eventId: next, settled: false });
    s.packets.push({ t: -0.28, kind: "dup", eventId: next, settled: false });

    eventTracks.current.set(next, {
      eventId: next,
      expected: 2,
      settled: 0,
      deliver: false,
      dup: false,
      skipped: false,
    });
    const flying = s.packets.filter((p) => !p.settled).length;
    setInFlight(flying);
  }, [syncHud]);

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
      drawArtSkeleton(ctx, w, h, "#fb923c");
      reportStageCharacterMetrics(c, null, w, h);
      return;
    }

    const s = sim.current;
    drawBackdrop(ctx, pack, w, h);
    const counterBox = layoutCounter(w, h, 8);
    const layout = layoutStage(pack, w, h, counterBox);
    drawBrokerGlow(ctx, layout.brokerX, layout.brokerY, s.pulse, reduced);

    const midY = layout.brokerY;
    const fromX = layout.brokerX - 24;
    const toX = layout.workerX + 40;
    for (const pkt of s.packets) {
      drawPacketTrail(ctx, pack, fromX, toX, midY, pkt.t, pkt.kind, layout.scale);
    }
    for (const marker of s.ackMarkers) {
      drawAckLostMarker(ctx, marker);
    }

    const poseFile = `worker-${s.pose === "idle" ? "idle" : s.pose}.webp`;
    const sprite = assetByFile(pack, poseFile) ?? assetByFile(pack, "worker-idle.webp");
    let charBounds: SpriteBounds | null = null;
    if (sprite) {
      drawSprite(ctx, sprite.img, sprite.meta, layout.workerX, layout.floorY, layout.scale);
      charBounds = spriteBounds(sprite.img, sprite.meta, layout.workerX, layout.floorY, layout.scale);
    }

    const hud = hudRef.current;
    drawCounterPanel(ctx, counterBox, hud.counter, hud.applied, hud.skipped, hud.brokerSends);

    reportStageCharacterMetrics(c, charBounds, w, h);
    const flyingNow = s.packets.filter((p) => !p.settled).length;
    const last =
      flyingNow === 0 && lastEventRef.current
        ? lastEventClause(lastEventRef.current.outcome, lastEventRef.current.eventId)
        : null;
    const statusNow = deriveAloStatus(
      handler,
      hud.counter,
      hud.brokerSends,
      hud.applied,
      hud.skipped,
      flyingNow,
      hud.sendSeq,
      last
    );
    if (statusElRef.current) statusElRef.current.textContent = statusNow;

    c.dataset.dtAloHandler = handler;
    c.dataset.dtAloCounter = String(hud.counter);
    c.dataset.dtAloBrokerSends = String(hud.brokerSends);
    c.dataset.dtAloApplied = String(hud.applied);
    c.dataset.dtAloSkipped = String(hud.skipped);
    c.dataset.dtAloInFlight = String(flyingNow);
    c.dataset.dtAloSendSeq = String(hud.sendSeq);
    c.dataset.dtAloPose = s.pose;
    c.dataset.dtAloStatus = statusNow;
    c.dataset.dtAloLastOutcome = lastEventRef.current?.outcome ?? "";
  }, [artReady, counter, brokerSends, applied, skipped, sendSeq, handler, reduced]);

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
      const step = reduced ? 0.09 : 0.02;

      if (s.poseHold > 0) {
        s.poseHold -= 1;
        if (s.poseHold === 0) {
          if (s.packets.some((p) => !p.settled && p.kind === "dup")) {
            s.pose = handlerRef.current === "naive" ? "dup" : "shield";
          } else if (!s.packets.some((p) => !p.settled)) {
            s.pose = "idle";
          }
        }
      }

      const layoutSnapshot = canvasRef.current
        ? (() => {
            const pack = packRef.current;
            const cw = canvasRef.current.clientWidth;
            const ch = canvasRef.current.clientHeight;
            if (!pack?.ready || cw < 2) return null;
            const counterBox = layoutCounter(cw, ch, 8);
            const layout = layoutStage(pack, cw, ch, counterBox);
            return {
              fromX: layout.brokerX - 24,
              toX: layout.workerX + 40,
              midY: layout.brokerY,
              ackLabelLift: ackLabelLift(layout.scale),
            };
          })()
        : null;

      const decay = reduced ? 0.07 : 0.03;
      s.ackMarkers = s.ackMarkers.map((m) => ({ ...m, life: m.life - decay })).filter((m) => m.life > 0);

      for (const pkt of s.packets) {
        const pace = pkt.kind === "dup" || pkt.kind === "skipped" ? step * 0.76 : step;
        pkt.t += pkt.settled ? step * 1.1 : pace;
        if (!pkt.settled && pkt.t >= settleThreshold(pkt.kind)) {
          pkt.settled = true;
          settlePacket(
            pkt,
            layoutSnapshot ?? {
              fromX: (canvasRef.current?.clientWidth ?? 320) * 0.75,
              toX: (canvasRef.current?.clientWidth ?? 320) * 0.25,
              midY: (canvasRef.current?.clientHeight ?? 240) * 0.48,
              ackLabelLift: ackLabelLift(0.35),
            }
          );
          if (pkt.kind === "dup") {
            s.pose = handlerRef.current === "naive" ? "dup" : "shield";
            s.poseHold = 26;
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
    <div className="dt-demo-root alo">
      <div className="alo-controls" role="group" aria-label="At-least-once handler behavior">
        <fieldset className="alo-modes">
          <legend className="alo-legend">Consumer handler</legend>
          <label className="alo-radio">
            <input
              type="radio"
              name="alo-handler"
              checked={handler === "naive"}
              onChange={() => setHandler("naive")}
            />
            Naive — every delivery mutates state
          </label>
          <label className="alo-radio">
            <input
              type="radio"
              name="alo-handler"
              checked={handler === "idempotent"}
              onChange={() => setHandler("idempotent")}
            />
            Idempotent — dedupe by message id before apply
          </label>
        </fieldset>
        <div className="alo-actions">
          <button type="button" onClick={sendOrderEvent}>
            Send order event
          </button>
          <button type="button" className="secondary" onClick={resetSim}>
            Reset counter
          </button>
        </div>
      </div>
      <p className="alo-status" ref={statusElRef} aria-live="polite" />
      <canvas ref={canvasRef} className="alo-canvas" aria-label="At-least-once redelivery simulation" />
      <style>{`${demoChromeCss}
        .alo { display: flex; flex-direction: column; gap: 0.55rem; --demo-accent: #fb923c; }
        .alo-controls { padding: 0.75rem 1rem; border-radius: 14px; background: rgba(2,8,18,0.72); border: 1px solid rgba(251,146,60,0.35); display: flex; flex-direction: column; gap: 0.65rem; }
        .alo-modes { margin: 0; padding: 0.55rem 0.65rem 0.7rem; border: 1px dashed rgba(148,163,184,0.35); border-radius: 10px; }
        .alo-legend { font-size: 0.82rem; color: #94a3b8; padding: 0 0.2rem; }
        .alo-radio { display: flex; align-items: center; gap: 0.45rem; min-height: 44px; font-size: 0.88rem; cursor: pointer; color: #e2e8f0; }
        .alo-actions { display: flex; flex-wrap: wrap; gap: 0.5rem; }
        .alo-actions button { flex: 1 1 auto; min-height: 44px; padding: 0.55rem 0.85rem; border-radius: 10px; border: 1px solid rgba(251,146,60,0.45); background: rgba(15,23,42,0.85); color: #fff7ed; cursor: pointer; }
        .alo-actions button.secondary { border-color: rgba(148,163,184,0.35); color: #cbd5e1; }
        .alo-status { margin: 0; font-size: 0.88rem; line-height: 1.45; color: #cbd5e1; min-height: calc(4 * 1.45em); }
        .alo-canvas { width: 100%; max-width: 100%; height: min(46vw, 400px); min-height: 280px; border-radius: 18px; border: 2px solid rgba(251,146,60,0.4); box-shadow: 0 24px 64px rgba(124,45,18,0.25); background: #020617; touch-action: manipulation; }
        @media (max-width: 559px) {
          .alo { gap: 0.4rem; }
          .alo-controls { padding: 0.5rem 0.65rem; gap: 0.45rem; }
          .alo-radio { font-size: 0.82rem; }
          .alo-status { font-size: 0.82rem; min-height: calc(4 * 1.45em); }
          .alo-canvas { height: min(58vw, 268px); min-height: 220px; }
        }
      `}</style>
    </div>
  );
}