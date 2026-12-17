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

const SLUG = "postels-law";

export type ParseMode = "strict" | "liberal";
export type PayloadKind = "clean" | "sloppy" | "coerce";

export type GateOutcome = "gate-reject" | "downstream-fail" | "delivered";

type PacketLeg = "to-gate" | "to-downstream" | "bounce";

type PacketFx = {
  t: number;
  leg: PacketLeg;
  settled: boolean;
};

type EngineerPose = "idle" | "send" | "strict" | "liberal" | "alarm" | "relieved";

type SimState = {
  pose: EngineerPose;
  poseHold: number;
  packets: PacketFx[];
  pulse: number;
  flashDownstream: number;
};

export function payloadLabel(kind: PayloadKind) {
  if (kind === "clean") return "Well-formed JSON";
  if (kind === "sloppy") return "Sloppy emit (extras + noise)";
  return 'Coerced types ("amount": string)';
}

export function lastOutcomeClause(outcome: GateOutcome, mode: ParseMode, kind: PayloadKind): string {
  if (outcome === "gate-reject") {
    return `Last: ${kind} payload rejected at strict gateway`;
  }
  if (outcome === "downstream-fail") {
    return `Last: ${kind} slipped through liberal gate; strict downstream failed`;
  }
  return `Last: ${kind} delivered end-to-end (conservative path)`;
}

/** Status line stays tied to the same counters the HUD shows. */
export function derivePlStatus(
  mode: ParseMode,
  accepted: number,
  rejected: number,
  downstreamFail: number,
  inFlight: number,
  sendSeq: number,
  lastClause: string | null
) {
  const core = `Gate accepted ${accepted} · Rejected ${rejected} · Downstream failed ${downstreamFail}`;
  if (sendSeq === 0 && inFlight === 0) {
    return `${core} — Pick parser strictness, emit shape, then send.`;
  }
  if (inFlight > 0) return `${core} · ${inFlight} in flight`;
  if (lastClause) return `${core} — ${lastClause}`;
  return core;
}

export function resolveOutcome(mode: ParseMode, kind: PayloadKind): GateOutcome {
  if (kind === "clean") return "delivered";
  if (mode === "strict") return "gate-reject";
  return "downstream-fail";
}

function poseForOutcome(outcome: GateOutcome, mode: ParseMode): EngineerPose {
  if (outcome === "gate-reject") return "strict";
  if (outcome === "downstream-fail") return "alarm";
  if (mode === "liberal" && outcome === "delivered") return "relieved";
  return "liberal";
}

function engineerFile(pose: EngineerPose) {
  return `engineer-${pose}.webp`;
}

function drawBackdrop(ctx: CanvasRenderingContext2D, pack: ArtPack, ww: number, hh: number) {
  const bg = assetByFile(pack, "bg-1-ops.webp");
  if (!bg) return;
  const scale = Math.max(ww / bg.img.width, hh / bg.img.height) * 1.03;
  const dw = bg.img.width * scale;
  const dh = bg.img.height * scale;
  ctx.drawImage(bg.img, (ww - dw) / 2, hh - dh, dw, dh);
}

function layoutScene(ww: number, hh: number) {
  const narrow = ww < 520;
  const floorY = hh * (narrow ? 0.86 : 0.84);
  const clientX = ww * (narrow ? 0.14 : 0.16);
  const gateX = ww * (narrow ? 0.5 : 0.48);
  const downstreamX = ww * (narrow ? 0.86 : 0.82);
  const hudTop = 8;
  const hudBottom = narrow ? 86 : 0;
  const wireY = narrow ? Math.max(hh * 0.48, hudBottom + 24) : hh * 0.44;
  return { clientX, gateX, downstreamX, wireY, floorY, narrow, hudTop, hudBottom };
}

function drawHudPanel(
  ctx: CanvasRenderingContext2D,
  ww: number,
  hh: number,
  narrow: boolean,
  accepted: number,
  rejected: number,
  downstreamFail: number,
  kind: PayloadKind,
  mode: ParseMode
) {
  const w = narrow ? Math.min(ww - 12, 168) : 188;
  const h = narrow ? 76 : 96;
  const x = 6;
  const y = 6;
  ctx.save();
  ctx.fillStyle = "rgba(6,14,26,0.92)";
  ctx.strokeStyle = "rgba(251,191,36,0.45)";
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, 8);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = "#94a3b8";
  ctx.font = `600 ${narrow ? 8 : 9}px ui-monospace, monospace`;
  ctx.textAlign = "left";
  ctx.fillText("GATEWAY", x + 8, y + (narrow ? 13 : 16));
  ctx.fillStyle = "#ecfdf5";
  ctx.font = `bold ${narrow ? 11 : 13}px ui-monospace, monospace`;
  ctx.fillText(mode === "strict" ? "STRICT" : "LIBERAL", x + 8, y + (narrow ? 28 : 34));
  ctx.fillStyle = "#cbd5e1";
  ctx.font = `${narrow ? 8 : 9}px ui-monospace, monospace`;
  const row = narrow ? 13 : 15;
  let ty = y + (narrow ? 44 : 52);
  ctx.fillText(`Acc ${accepted} · Rej ${rejected}`, x + 8, ty);
  ty += row;
  ctx.fillText(`Downstream fail ${downstreamFail}`, x + 8, ty);
  ty += row;
  const shortKind = kind === "clean" ? "clean" : kind === "sloppy" ? "sloppy" : "coerce";
  ctx.fillStyle = "#5eead4";
  ctx.fillText(`Emit: ${shortKind}`, x + 8, ty);
  ctx.restore();
}

function drawWire(ctx: CanvasRenderingContext2D, x1: number, x2: number, y: number) {
  ctx.save();
  ctx.strokeStyle = "rgba(45,212,191,0.35)";
  ctx.lineWidth = 2;
  ctx.setLineDash([6, 6]);
  ctx.beginPath();
  ctx.moveTo(x1, y);
  ctx.lineTo(x2, y);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.restore();
}

function drawDownstreamRack(ctx: CanvasRenderingContext2D, x: number, y: number, flash: number, ww: number) {
  const w = Math.min(56, ww * 0.14);
  const h = w * 1.35;
  const left = x - w / 2;
  const top = y - h * 0.55;
  ctx.save();
  ctx.fillStyle = flash > 0.05 ? `rgba(251,113,133,${0.2 + flash * 0.5})` : "rgba(15,23,42,0.85)";
  ctx.strokeStyle = flash > 0.05 ? "#fb7185" : "rgba(148,163,184,0.45)";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(left, top, w, h, 6);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = "#94a3b8";
  ctx.font = `bold ${Math.max(7, w * 0.16)}px ui-monospace, monospace`;
  ctx.textAlign = "center";
  ctx.fillText("STRICT", x, top + h * 0.38);
  ctx.font = `${Math.max(6, w * 0.13)}px ui-monospace, monospace`;
  ctx.fillText("svc", x, top + h * 0.55);
  ctx.restore();
}

function drawPacket(
  ctx: CanvasRenderingContext2D,
  pack: ArtPack,
  x: number,
  y: number,
  scale: number,
  alpha: number,
  kind: "envelope" | "reject" | "accept"
) {
  const file = kind === "reject" ? "fx-reject.webp" : kind === "accept" ? "fx-accept.webp" : "fx-envelope.webp";
  const fx = assetByFile(pack, file);
  if (!fx) return;
  ctx.save();
  ctx.globalAlpha = alpha;
  drawSprite(ctx, fx.img, fx.meta, x, y, scale);
  ctx.restore();
}

export default function PostelsLawDemo() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const statusElRef = useRef<HTMLParagraphElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const reduced = useReducedMotion() ?? false;
  const [parseMode, setParseMode] = useState<ParseMode>("liberal");
  const [payloadKind, setPayloadKind] = useState<PayloadKind>("sloppy");
  const [accepted, setAccepted] = useState(0);
  const [rejected, setRejected] = useState(0);
  const [downstreamFail, setDownstreamFail] = useState(0);
  const [inFlight, setInFlight] = useState(0);
  const [sendSeq, setSendSeq] = useState(0);
  const [artReady, setArtReady] = useState(false);
  const packRef = useRef<ArtPack | null>(null);
  const sim = useRef<SimState>({ pose: "idle", poseHold: 0, packets: [], pulse: 0, flashDownstream: 0 });
  const countersRef = useRef({ accepted: 0, rejected: 0, downstreamFail: 0, sendSeq: 0 });
  const lastClauseRef = useRef<string | null>(null);
  const modeRef = useRef(parseMode);
  const payloadRef = useRef(payloadKind);
  const pendingOutcome = useRef<GateOutcome | null>(null);
  modeRef.current = parseMode;
  payloadRef.current = payloadKind;

  const syncCounters = useCallback(() => {
    const c = countersRef.current;
    setAccepted(c.accepted);
    setRejected(c.rejected);
    setDownstreamFail(c.downstreamFail);
    setSendSeq(c.sendSeq);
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

  const resetCounters = useCallback(() => {
    countersRef.current = { accepted: 0, rejected: 0, downstreamFail: 0, sendSeq: 0 };
    lastClauseRef.current = null;
    pendingOutcome.current = null;
    syncCounters();
    setInFlight(0);
    sim.current = { pose: "idle", poseHold: 0, packets: [], pulse: 0, flashDownstream: 0 };
  }, [syncCounters]);

  const settleRun = useCallback(
    (outcome: GateOutcome) => {
      const mode = modeRef.current;
      const kind = payloadRef.current;
      const c = countersRef.current;
      if (outcome === "gate-reject") c.rejected += 1;
      else {
        c.accepted += 1;
        if (outcome === "downstream-fail") c.downstreamFail += 1;
      }
      lastClauseRef.current = lastOutcomeClause(outcome, mode, kind);
      syncCounters();
      const pose = poseForOutcome(outcome, mode);
      sim.current.pose = pose;
      sim.current.poseHold = reduced ? 18 : 32;
      if (outcome === "downstream-fail") sim.current.flashDownstream = 1;
    },
    [reduced, syncCounters]
  );

  const sendPayload = useCallback(() => {
    const s = sim.current;
    if (s.packets.some((p) => !p.settled)) return;
    const outcome = resolveOutcome(modeRef.current, payloadRef.current);
    pendingOutcome.current = outcome;
    countersRef.current.sendSeq += 1;
    syncCounters();
    s.pose = "send";
    s.poseHold = reduced ? 12 : 22;
    s.packets.push({ t: 0, leg: "to-gate", settled: false });
    setInFlight(1);
  }, [reduced, syncCounters]);

  const paint = useCallback(() => {
    const c = canvasRef.current;
    const pack = packRef.current;
    if (!c) return;
    const ctx = c.getContext("2d");
    if (!ctx) return;
    const dpr = getCanvasDpr();
    const ww = c.clientWidth;
    const hh = c.clientHeight;
    if (ww < 2) return;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, c.width, c.height);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    if (!pack?.ready) {
      drawArtSkeleton(ctx, ww, hh, "#fbbf24");
      reportStageCharacterMetrics(c, null, ww, hh);
      return;
    }

    const layout = layoutScene(ww, hh);
    drawBackdrop(ctx, pack, ww, hh);
    drawWire(ctx, layout.clientX + 24, layout.gateX - 20, layout.wireY);
    drawWire(ctx, layout.gateX + 20, layout.downstreamX - 28, layout.wireY);

    const cSnap = countersRef.current;
    drawHudPanel(
      ctx,
      ww,
      hh,
      layout.narrow,
      cSnap.accepted,
      cSnap.rejected,
      cSnap.downstreamFail,
      payloadRef.current,
      modeRef.current
    );
    drawDownstreamRack(ctx, layout.downstreamX, layout.floorY, sim.current.flashDownstream, ww);

    const eng = assetByFile(pack, engineerFile(sim.current.pose));
    let scale = eng ? (hh * (layout.narrow ? 0.34 : 0.4)) / eng.img.height : 0.38;
    let charBounds: SpriteBounds | null = null;
    if (eng) {
      for (let i = 0; i < 8; i++) {
        const b = spriteBounds(eng.img, eng.meta, layout.gateX, layout.floorY, scale);
        if (b.left > layout.hudTop + 4 && b.right < ww - 6 && b.bottom <= hh - 4) break;
        scale *= 0.92;
      }
      drawSprite(ctx, eng.img, eng.meta, layout.gateX, layout.floorY, scale);
      charBounds = spriteBounds(eng.img, eng.meta, layout.gateX, layout.floorY, scale);
    }
    reportStageCharacterMetrics(c, charBounds, ww, hh);

    const envelopeFx = assetByFile(pack, "fx-envelope.webp");
    const refFxH = envelopeFx?.img.height ?? 120;
    const minPktPx = layout.narrow ? 30 : 28;
    const pktScale = Math.max((hh * 0.22) / refFxH, minPktPx / refFxH);
    for (const pkt of sim.current.packets) {
      const t = Math.max(0, Math.min(1, pkt.t));
      let x = layout.clientX;
      let y = layout.wireY;
      let icon: "envelope" | "reject" | "accept" = "envelope";
      if (pkt.leg === "to-gate") {
        x = layout.clientX + (layout.gateX - layout.clientX) * t;
        if (layout.narrow && x < layout.clientX + 44) {
          y = layout.wireY + Math.min(14, layout.hudBottom * 0.12);
        }
      } else if (pkt.leg === "to-downstream") {
        x = layout.gateX + (layout.downstreamX - layout.gateX) * t;
        icon = "accept";
      } else {
        x = layout.gateX + (layout.clientX - layout.gateX) * t;
        icon = "reject";
      }
      drawPacket(ctx, pack, x, y, pktScale, 0.95, icon);
    }

    const flyingNow = sim.current.packets.filter((p) => !p.settled).length;
    const statusNow = derivePlStatus(
      modeRef.current,
      cSnap.accepted,
      cSnap.rejected,
      cSnap.downstreamFail,
      flyingNow,
      cSnap.sendSeq,
      lastClauseRef.current
    );
    if (statusElRef.current) statusElRef.current.textContent = statusNow;

    c.dataset.dtPlParse = modeRef.current;
    c.dataset.dtPlPayload = payloadRef.current;
    c.dataset.dtPlPose = sim.current.pose;
    c.dataset.dtPlAccepted = String(cSnap.accepted);
    c.dataset.dtPlRejected = String(cSnap.rejected);
    c.dataset.dtPlDownstreamFail = String(cSnap.downstreamFail);
    c.dataset.dtPlInFlight = String(flyingNow);
    c.dataset.dtPlSendSeq = String(cSnap.sendSeq);
    c.dataset.dtPlLastOutcome = pendingOutcome.current ?? "";
    c.dataset.dtPlStatus = statusNow;
  }, [artReady, accepted, rejected, downstreamFail, sendSeq, parseMode, payloadKind, reduced]);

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
    const step = reduced ? 0.07 : 0.022;

    const tick = () => {
      const s = sim.current;
      s.pulse += reduced ? 0 : 0.04;
      if (s.flashDownstream > 0) s.flashDownstream = Math.max(0, s.flashDownstream - (reduced ? 0.04 : 0.018));

      if (s.poseHold > 0) {
        s.poseHold -= 1;
        if (s.poseHold === 0 && s.packets.length === 0) s.pose = "idle";
      }

      const layout = layoutScene(c.clientWidth, c.clientHeight);

      for (const pkt of s.packets) {
        if (pkt.settled) {
          pkt.t += step * 1.2;
          continue;
        }
        pkt.t += step;
        if (pkt.leg === "to-gate" && pkt.t >= 0.92) {
          pkt.t = 0;
          pkt.settled = true;
          const outcome = pendingOutcome.current;
          if (outcome === "gate-reject") {
            pkt.leg = "bounce";
            pkt.settled = false;
            settleRun(outcome);
          } else {
            pkt.leg = "to-downstream";
            pkt.settled = false;
          }
        } else if (pkt.leg === "to-downstream" && pkt.t >= 0.92) {
          pkt.t = 1;
          pkt.settled = true;
          settleRun(pendingOutcome.current ?? "delivered");
        } else if (pkt.leg === "bounce" && pkt.t >= 0.92) {
          pkt.t = 1;
          pkt.settled = true;
        }
      }

      s.packets = s.packets.filter((p) => p.t < 1.05);
      const flying = s.packets.filter((p) => !p.settled || p.t < 1).length;
      setInFlight((prev) => (prev === flying ? prev : flying));

      paint();
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
    };
  }, [paint, reduced, artReady, settleRun]);

  return (
    <div className="dt-demo-root pl" ref={wrapRef}>
      <div className="pl-controls" role="group" aria-label="Postel's Law gateway lab">
        <fieldset className="pl-modes">
          <legend className="pl-legend">Gateway parser</legend>
          <label className="pl-radio">
            <input
              type="radio"
              name="pl-parse"
              checked={parseMode === "strict"}
              onChange={() => setParseMode("strict")}
            />
            Strict — reject unknowns and sloppy bytes at the edge
          </label>
          <label className="pl-radio">
            <input
              type="radio"
              name="pl-parse"
              checked={parseMode === "liberal"}
              onChange={() => setParseMode("liberal")}
            />
            Liberal — trim, coerce, and forgive on the way in
          </label>
        </fieldset>
        <fieldset className="pl-modes">
          <legend className="pl-legend">Emitter (what you send)</legend>
          <label className="pl-radio">
            <input
              type="radio"
              name="pl-payload"
              checked={payloadKind === "clean"}
              onChange={() => setPayloadKind("clean")}
            />
            Conservative — schema-clean JSON
          </label>
          <label className="pl-radio">
            <input
              type="radio"
              name="pl-payload"
              checked={payloadKind === "sloppy"}
              onChange={() => setPayloadKind("sloppy")}
            />
            Sloppy — extra fields and trailing noise
          </label>
          <label className="pl-radio">
            <input
              type="radio"
              name="pl-payload"
              checked={payloadKind === "coerce"}
              onChange={() => setPayloadKind("coerce")}
            />
            Ambiguous — string amount parsers may coerce
          </label>
        </fieldset>
        <div className="pl-actions">
          <button type="button" onClick={sendPayload}>
            Send through gateway
          </button>
          <button type="button" className="secondary" onClick={resetCounters}>
            Reset counters
          </button>
        </div>
      </div>
      <p className="pl-status" ref={statusElRef} aria-live="polite" />
      <canvas ref={canvasRef} className="pl-canvas" aria-label="Postel's Law gateway simulation" />
      <style>{demoChromeCss}{`
        .pl { display: flex; flex-direction: column; gap: 0.55rem; --demo-accent: #fbbf24; }
        .pl-controls { padding: 0.75rem 1rem; border-radius: 14px; background: rgba(2,8,18,0.72); border: 1px solid rgba(251,191,36,0.28); display: flex; flex-direction: column; gap: 0.65rem; }
        .pl-modes { margin: 0; padding: 0.55rem 0.65rem 0.7rem; border: 1px dashed rgba(148,163,184,0.35); border-radius: 10px; }
        .pl-legend { font-size: 0.82rem; color: #94a3b8; padding: 0 0.2rem; }
        .pl-radio { display: flex; align-items: center; gap: 0.45rem; min-height: 44px; font-size: 0.88rem; cursor: pointer; color: #e2e8f0; }
        .pl-actions { display: flex; flex-wrap: wrap; gap: 0.5rem; }
        .pl-actions button { flex: 1 1 auto; min-height: 44px; padding: 0.55rem 0.85rem; border-radius: 10px; border: 1px solid rgba(251,191,36,0.45); background: rgba(15,23,42,0.85); color: #fffbeb; cursor: pointer; }
        .pl-actions button.secondary { border-color: rgba(148,163,184,0.35); color: #cbd5e1; }
        .pl-status { margin: 0; font-size: 0.88rem; line-height: 1.45; color: #cbd5e1; min-height: calc(3 * 1.45em); }
        .pl-canvas { width: 100%; max-width: 100%; height: min(46vw, 400px); min-height: 280px; border-radius: 18px; border: 2px solid rgba(251,191,36,0.38); box-shadow: 0 24px 64px rgba(180,83,9,0.22); background: #020617; touch-action: manipulation; }
        @media (max-width: 559px) {
          .pl { gap: 0.4rem; }
          .pl-controls { padding: 0.5rem 0.65rem; gap: 0.45rem; }
          .pl-radio { font-size: 0.82rem; }
          .pl-status { font-size: 0.82rem; }
          .pl-canvas { height: min(58vw, 268px); min-height: 220px; }
        }
      `}</style>
    </div>
  );
}