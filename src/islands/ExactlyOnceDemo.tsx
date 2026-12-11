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

type LostMarker = { x: number; y: number; life: number };

type EventTrack = {
  eventId: number;
  expected: number;
  settled: number;
  deliver: boolean;
  dup: boolean;
  lost: boolean;
  deduped: boolean;
};

type SimState = {
  pose: WorkerPose;
  poseHold: number;
  packets: PacketFx[];
  pulse: number;
  lostMarkers: LostMarker[];
};

export type LastEventOutcome =
  | "applied"
  | "lost"
  | "dup-charge"
  | "deduped-ok"
  | "deduped-only";

function payLabel(eventId: number) {
  return `pay-${eventId}`;
}

function lastEventClause(outcome: LastEventOutcome, eventId: number) {
  const pay = payLabel(eventId);
  const charge = (CHARGE_CENTS / 100).toFixed(0);
  switch (outcome) {
    case "applied":
      return `Last: ${pay} applied (+$${charge})`;
    case "lost":
      return `Last: ${pay} lost on wire, ledger unchanged`;
    case "dup-charge":
      return `Last: ${pay} retry duplicated the charge`;
    case "deduped-ok":
      return `Last: ${pay} applied once, retry deduped`;
    case "deduped-only":
      return `Last: ${pay} deduped, ledger unchanged`;
    default: {
      const _exhaustive: never = outcome;
      return _exhaustive;
    }
  }
}

export function classifyEventOutcome(track: EventTrack): LastEventOutcome | null {
  if (track.settled < track.expected) return null;
  if (track.lost && !track.deliver && !track.dup) return "lost";
  if (track.deliver && track.dup) return "dup-charge";
  if (track.deliver && track.deduped) return "deduped-ok";
  if (track.deliver) return "applied";
  if (track.deduped) return "deduped-only";
  return null;
}

type LedgerBox = { x: number; y: number; w: number; h: number; compact: boolean };

function settleThreshold(kind: PacketKind) {
  if (kind === "lost") return 0.78;
  if (kind === "deduped") return 0.96;
  return 0.92;
}

function idleHint(m: DeliveryMode) {
  if (m === "at-most-once") {
    return "No retry — events can vanish on the wire.";
  }
  if (m === "exactly-once") {
    return "Dedupe + idempotent apply before state changes.";
  }
  return "Retries until ACK; duplicates can inflate the ledger.";
}

/** Status is always derived from the same counters shown in the ledger HUD. */
export function deriveEoStatus(
  mode: DeliveryMode,
  ledgerCents: number,
  applied: number,
  lost: number,
  dupBlocked: number,
  inFlight: number,
  sendSeq: number,
  lastClause: string | null
) {
  const dollars = (ledgerCents / 100).toFixed(2);
  const core = `$${dollars} on ledger · Applied ${applied} · Lost ${lost} · Deduped ${dupBlocked}`;
  if (sendSeq === 0 && inFlight === 0) return `${core} — ${idleHint(mode)}`;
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

function layoutLedger(ww: number, hh: number, hudTop: number): LedgerBox {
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

function drawLedgerPanel(
  ctx: CanvasRenderingContext2D,
  box: LedgerBox,
  ledgerCents: number,
  applied: number,
  lost: number,
  dupBlocked: number
) {
  const { x, y, w, h, compact } = box;
  ctx.save();
  ctx.fillStyle = "rgba(6,14,26,0.92)";
  ctx.strokeStyle = "rgba(45,212,191,0.45)";
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, compact ? 8 : 10);
  ctx.fill();
  ctx.stroke();
  const labelSize = compact ? 9 : 11;
  const moneySize = compact ? 16 : 22;
  const rowSize = compact ? 9 : 11;
  ctx.fillStyle = "#94a3b8";
  ctx.font = `600 ${labelSize}px ui-monospace, monospace`;
  ctx.textAlign = "left";
  ctx.fillText("LEDGER", x + 8, y + (compact ? 14 : 20));
  ctx.fillStyle = "#ecfdf5";
  ctx.font = `bold ${moneySize}px ui-monospace, monospace`;
  ctx.fillText(`$${(ledgerCents / 100).toFixed(2)}`, x + 8, y + (compact ? 32 : 46));
  ctx.fillStyle = "#cbd5e1";
  ctx.font = `${rowSize}px ui-monospace, monospace`;
  const row1 = y + (compact ? 48 : 66);
  const row2 = y + (compact ? 60 : 82);
  const row3 = y + (compact ? 72 : 98);
  ctx.fillText(`Applied: ${applied}`, x + 8, row1);
  ctx.fillText(`Lost: ${lost}`, x + 8, row2);
  ctx.fillText(compact ? `Dedup: ${dupBlocked}` : `Deduped: ${dupBlocked}`, x + 8, row3);
  ctx.restore();
}

function drawBrokerGlow(ctx: CanvasRenderingContext2D, cx: number, cy: number, pulse: number, reduced: boolean) {
  const r = 34 + (reduced ? 0 : Math.sin(pulse) * 4);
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
  drawSprite(ctx, fx.img, fx.meta, x, midY, scale * 0.5);
  ctx.restore();
}

function drawLostMarker(ctx: CanvasRenderingContext2D, marker: LostMarker, reduced: boolean) {
  const alpha = Math.max(0, Math.min(1, marker.life));
  if (alpha <= 0.02) return;
  ctx.save();
  ctx.globalAlpha = alpha * (reduced ? 0.85 : 1);
  ctx.font = "bold 11px ui-monospace, monospace";
  ctx.textAlign = "center";
  ctx.fillStyle = "#fb7185";
  ctx.strokeStyle = "rgba(15,23,42,0.85)";
  ctx.lineWidth = 3;
  ctx.strokeText("lost", marker.x, marker.y - 6);
  ctx.fillText("lost", marker.x, marker.y - 6);
  ctx.restore();
}

function layoutWorker(pack: ArtPack, ww: number, hh: number, ledgerBox: LedgerBox) {
  const idle = assetByFile(pack, "worker-idle.webp");
  const narrow = ww < 520;
  const hudTop = 8;
  const floorY = hh * (narrow ? 0.84 : 0.82);
  let scale = idle ? (hh * (narrow ? 0.32 : 0.42)) / idle.img.height : 0.4;
  const workerX = ww * (narrow ? 0.11 : 0.18);
  const brokerX = ww * (narrow ? 0.48 : 0.52);
  const brokerY = hh * (narrow ? 0.44 : 0.48);

  if (idle) {
    for (let i = 0; i < 10; i++) {
      const b = spriteBounds(idle.img, idle.meta, workerX, floorY, scale);
      const maxRight = narrow ? ww * 0.36 : ww * 0.42;
      const ledgerRect = {
        left: ledgerBox.x,
        top: ledgerBox.y,
        right: ledgerBox.x + ledgerBox.w,
        bottom: ledgerBox.y + ledgerBox.h,
      };
      const workerOk =
        b.right < maxRight && b.top >= hudTop + 2 && b.bottom <= hh - 6 && !rectsOverlap(b, ledgerRect, 8);
      if (workerOk) break;
      scale *= 0.93;
    }
  }

  return { workerX, floorY, scale, brokerX, brokerY, hudTop };
}

export default function ExactlyOnceDemo() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const statusElRef = useRef<HTMLParagraphElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const reduced = useReducedMotion() ?? false;
  const [mode, setMode] = useState<DeliveryMode>("at-least-once");
  const [ledgerCents, setLedgerCents] = useState(0);
  const [applied, setApplied] = useState(0);
  const [lost, setLost] = useState(0);
  const [dupBlocked, setDupBlocked] = useState(0);
  const [inFlight, setInFlight] = useState(0);
  const [sendSeq, setSendSeq] = useState(0);
  const [artReady, setArtReady] = useState(false);
  const packRef = useRef<ArtPack | null>(null);
  const sim = useRef<SimState>({ pose: "idle", poseHold: 0, packets: [], pulse: 0, lostMarkers: [] });
  const seenKeys = useRef<Set<string>>(new Set());
  const eventTracks = useRef<Map<number, EventTrack>>(new Map());
  const lastEventRef = useRef<{ eventId: number; outcome: LastEventOutcome } | null>(null);
  const hudRef = useRef({ ledgerCents: 0, applied: 0, lost: 0, dupBlocked: 0, sendSeq: 0 });
  const modeRef = useRef(mode);
  modeRef.current = mode;

  const syncHudState = useCallback(() => {
    const h = hudRef.current;
    setLedgerCents(h.ledgerCents);
    setApplied(h.applied);
    setLost(h.lost);
    setDupBlocked(h.dupBlocked);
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
    hudRef.current = { ledgerCents: 0, applied: 0, lost: 0, dupBlocked: 0, sendSeq: 0 };
    syncHudState();
    setInFlight(0);
    seenKeys.current.clear();
    eventTracks.current.clear();
    lastEventRef.current = null;
    sim.current = { pose: "idle", poseHold: 0, packets: [], pulse: 0, lostMarkers: [] };
  }, [syncHudState]);

  useEffect(() => {
    resetSim();
  }, [mode, resetSim]);

  const finishEventIfReady = useCallback((eventId: number) => {
    const track = eventTracks.current.get(eventId);
    if (!track) return;
    const outcome = classifyEventOutcome(track);
    if (!outcome) return;
    const prev = lastEventRef.current;
    if (!prev || eventId >= prev.eventId) {
      lastEventRef.current = { eventId, outcome };
    }
  }, []);

  const settlePacket = useCallback(
    (pkt: PacketFx, layout: { fromX: number; toX: number; midY: number }) => {
      const h = hudRef.current;
      const track = eventTracks.current.get(pkt.eventId);
      if (track) {
        track.settled += 1;
        if (pkt.kind === "deliver") track.deliver = true;
        if (pkt.kind === "dup") track.dup = true;
        if (pkt.kind === "lost") track.lost = true;
        if (pkt.kind === "deduped") track.deduped = true;
      }
      if (pkt.kind === "deliver") {
        h.ledgerCents += CHARGE_CENTS;
        h.applied += 1;
      } else if (pkt.kind === "dup") {
        h.ledgerCents += CHARGE_CENTS;
        h.applied += 1;
      } else if (pkt.kind === "lost") {
        h.lost += 1;
        const t = settleThreshold("lost");
        const x = layout.fromX + (layout.toX - layout.fromX) * t;
        sim.current.lostMarkers.push({ x, y: layout.midY, life: 1 });
      } else if (pkt.kind === "deduped") {
        h.dupBlocked += 1;
      }
      syncHudState();
      finishEventIfReady(pkt.eventId);
    },
    [syncHudState, finishEventIfReady]
  );

  const publishEvent = useCallback(() => {
    const next = hudRef.current.sendSeq + 1;
    hudRef.current.sendSeq = next;
    syncHudState();
    const key = `pay-${next}`;
    const s = sim.current;

    s.pose = "send";
    s.poseHold = 24;

    if (mode === "at-most-once") {
      if (next % 2 === 0) {
        s.packets.push({ t: 0, kind: "lost", eventId: next, settled: false });
        eventTracks.current.set(next, {
          eventId: next,
          expected: 1,
          settled: 0,
          deliver: false,
          dup: false,
          lost: false,
          deduped: false,
        });
      } else {
        s.packets.push({ t: 0, kind: "deliver", eventId: next, settled: false });
        eventTracks.current.set(next, {
          eventId: next,
          expected: 1,
          settled: 0,
          deliver: false,
          dup: false,
          lost: false,
          deduped: false,
        });
      }
      setInFlight((n) => n + 1);
      return;
    }

    if (mode === "at-least-once") {
      s.packets.push({ t: 0, kind: "deliver", eventId: next, settled: false });
      s.packets.push({ t: -0.16, kind: "dup", eventId: next, settled: false });
      eventTracks.current.set(next, {
        eventId: next,
        expected: 2,
        settled: 0,
        deliver: false,
        dup: false,
        lost: false,
        deduped: false,
      });
      s.poseHold = 30;
      setInFlight((n) => n + 2);
      return;
    }

    if (seenKeys.current.has(key)) {
      s.packets.push({ t: 0, kind: "deduped", eventId: next, settled: false });
      eventTracks.current.set(next, {
        eventId: next,
        expected: 1,
        settled: 0,
        deliver: false,
        dup: false,
        lost: false,
        deduped: false,
      });
      s.pose = "shield";
      s.poseHold = 30;
      setInFlight((n) => n + 1);
      return;
    }
    seenKeys.current.add(key);
    s.packets.push({ t: 0, kind: "deliver", eventId: next, settled: false });
    s.packets.push({ t: -0.14, kind: "deduped", eventId: next, settled: false });
    eventTracks.current.set(next, {
      eventId: next,
      expected: 2,
      settled: 0,
      deliver: false,
      dup: false,
      lost: false,
      deduped: false,
    });
    setInFlight((n) => n + 2);
    s.pose = "shield";
    s.poseHold = 34;
  }, [mode, syncHudState]);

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
    const ledgerBox = layoutLedger(w, h, 8);
    const layout = layoutWorker(pack, w, h, ledgerBox);
    drawBrokerGlow(ctx, layout.brokerX, layout.brokerY, s.pulse, reduced);

    const midY = layout.brokerY;
    const fromX = layout.workerX + 36;
    const toX = layout.brokerX;
    for (const pkt of s.packets) {
      drawPacketTrail(ctx, pack, fromX, toX, midY, pkt.t, pkt.kind, layout.scale);
    }
    for (const marker of s.lostMarkers) {
      drawLostMarker(ctx, marker, reduced);
    }

    const poseFile = `worker-${s.pose === "idle" ? "idle" : s.pose}.webp`;
    const sprite = assetByFile(pack, poseFile) ?? assetByFile(pack, "worker-idle.webp");
    let charBounds: SpriteBounds | null = null;
    if (sprite) {
      drawSprite(ctx, sprite.img, sprite.meta, layout.workerX, layout.floorY, layout.scale);
      charBounds = spriteBounds(sprite.img, sprite.meta, layout.workerX, layout.floorY, layout.scale);
    }

    const hud = hudRef.current;
    drawLedgerPanel(ctx, ledgerBox, hud.ledgerCents, hud.applied, hud.lost, hud.dupBlocked);

    const ledgerRect = {
      left: ledgerBox.x,
      top: ledgerBox.y,
      right: ledgerBox.x + ledgerBox.w,
      bottom: ledgerBox.y + ledgerBox.h,
    };
    let ledgerClear = ledgerBox.x >= 4 && ledgerBox.y >= 4 && ledgerBox.x + ledgerBox.w <= w - 4;
    if (charBounds) ledgerClear &&= !rectsOverlap(charBounds, ledgerRect, 6);
    for (const pkt of s.packets) {
      if (pkt.settled) continue;
      const t = Math.max(0, Math.min(1, pkt.t));
      const px = fromX + (toX - fromX) * t;
      const fxHalf = 28 * layout.scale * 0.5;
      if (rectsOverlap({ left: px - fxHalf, right: px + fxHalf, top: midY - fxHalf, bottom: midY + fxHalf }, ledgerRect, 2)) {
        ledgerClear = false;
      }
    }

    reportStageCharacterMetrics(c, charBounds, w, h);
    const flyingNow = s.packets.filter((p) => !p.settled).length;
    const last =
      flyingNow === 0 && lastEventRef.current
        ? lastEventClause(lastEventRef.current.outcome, lastEventRef.current.eventId)
        : null;
    const statusNow = deriveEoStatus(
      mode,
      hud.ledgerCents,
      hud.applied,
      hud.lost,
      hud.dupBlocked,
      flyingNow,
      hud.sendSeq,
      last
    );
    if (statusElRef.current) statusElRef.current.textContent = statusNow;
    c.dataset.dtEoMode = mode;
    c.dataset.dtEoLedger = String(hud.ledgerCents);
    c.dataset.dtEoPose = s.pose;
    c.dataset.dtEoApplied = String(hud.applied);
    c.dataset.dtEoLost = String(hud.lost);
    c.dataset.dtEoDupBlocked = String(hud.dupBlocked);
    c.dataset.dtEoInFlight = String(flyingNow);
    c.dataset.dtEoStatus = statusNow;
    c.dataset.dtEoSendSeq = String(hud.sendSeq);
    c.dataset.dtEoLastOutcome = lastEventRef.current?.outcome ?? "";
    c.dataset.dtEoLedgerClear = ledgerClear ? "1" : "0";
  }, [artReady, ledgerCents, applied, lost, dupBlocked, sendSeq, mode, reduced]);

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

      const layoutSnapshot = canvasRef.current
        ? (() => {
            const pack = packRef.current;
            const w = canvasRef.current.clientWidth;
            const h = canvasRef.current.clientHeight;
            if (!pack?.ready || w < 2) return null;
            const ledgerBox = layoutLedger(w, h, 8);
            const layout = layoutWorker(pack, w, h, ledgerBox);
            return {
              fromX: layout.workerX + 36,
              toX: layout.brokerX,
              midY: layout.brokerY,
            };
          })()
        : null;

      const decay = reduced ? 0.06 : 0.028;
      s.lostMarkers = s.lostMarkers
        .map((m) => ({ ...m, life: m.life - decay }))
        .filter((m) => m.life > 0);

      for (const pkt of s.packets) {
        const pace = pkt.kind === "dup" || pkt.kind === "deduped" ? step * 0.74 : step;
        pkt.t += pkt.settled ? step * 1.1 : pace;
        if (!pkt.settled && pkt.t >= settleThreshold(pkt.kind)) {
          pkt.settled = true;
          settlePacket(
            pkt,
            layoutSnapshot ?? {
              fromX: (canvasRef.current?.clientWidth ?? 320) * 0.2,
              toX: (canvasRef.current?.clientWidth ?? 320) * 0.5,
              midY: (canvasRef.current?.clientHeight ?? 240) * 0.48,
            }
          );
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
      <p className="eo-status" ref={statusElRef} aria-live="polite" />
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
        .eo-status { margin: 0; font-size: 0.88rem; line-height: 1.45; color: #cbd5e1; min-height: calc(2 * 1.45em); }
        .eo-canvas { width: 100%; max-width: 100%; height: min(46vw, 400px); min-height: 280px; border-radius: 18px; border: 2px solid rgba(45,212,191,0.4); box-shadow: 0 24px 64px rgba(15,118,110,0.28); background: #020617; touch-action: manipulation; }
        @media (max-width: 559px) {
          .eo { gap: 0.4rem; }
          .eo-controls { padding: 0.5rem 0.65rem; gap: 0.45rem; }
          .eo-radio { font-size: 0.82rem; }
          .eo-status { font-size: 0.82rem; min-height: calc(3 * 1.45em); }
          .eo-canvas { height: min(58vw, 268px); min-height: 220px; }
        }
        @media (min-width: 390px) and (max-width: 559px) {
          .eo-status { min-height: calc(2 * 1.45em); }
        }
      `}</style>
    </div>
  );
}