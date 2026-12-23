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
  unionBounds,
  type ArtPack,
  type SpriteBounds,
} from "./art-pack";

const SLUG = "lamport-clocks";
type NodeId = "A" | "B" | "C";
const NODES: NodeId[] = ["A", "B", "C"];
type NodePose = "idle" | "emit" | "receive" | "tick";

type LogEvent = {
  seq: number;
  node: NodeId;
  lamport: number;
  kind: "local" | "receive";
};

type MsgFx = {
  from: NodeId;
  to: NodeId;
  sentTs: number;
  t: number;
  settled: boolean;
};

export function lamportOnLocal(clock: number) {
  return clock + 1;
}

export function lamportOnReceive(local: number, sentTs: number) {
  return Math.max(local, sentTs) + 1;
}

const ORDER_STATUS_TAIL = 6;
const TIMELINE_SLOT_MIN_PX = 42;
const TIMELINE_EARLIER_RESERVE_PX = 56;

function sortEvents(events: LogEvent[]) {
  return [...events].sort((a, b) =>
    a.lamport !== b.lamport ? a.lamport - b.lamport : a.node.localeCompare(b.node)
  );
}

export function formatOrder(events: LogEvent[]) {
  return sortEvents(events)
    .map((e) => `${e.lamport}@${e.node}`)
    .join(" → ");
}

/** Cap global-order text so the status block stays compact when the log grows. */
export function formatOrderForStatus(events: LogEvent[]) {
  const sorted = sortEvents(events);
  if (sorted.length <= ORDER_STATUS_TAIL) {
    return sorted.map((e) => `${e.lamport}@${e.node}`).join(" → ");
  }
  const hidden = sorted.length - ORDER_STATUS_TAIL;
  const tail = sorted
    .slice(-ORDER_STATUS_TAIL)
    .map((e) => `${e.lamport}@${e.node}`)
    .join(" → ");
  return `… (+${hidden} earlier) → ${tail}`;
}

function timelineVisibleCapacity(ww: number, needsEarlierPill: boolean) {
  const pillPad = 10;
  const labelInset = 18;
  const innerRight = ww - pillPad - labelInset;
  let innerLeft = pillPad + labelInset;
  if (needsEarlierPill) innerLeft += TIMELINE_EARLIER_RESERVE_PX;
  const innerW = innerRight - innerLeft;
  return { innerLeft, innerRight, innerW, maxVisible: Math.max(1, Math.floor(innerW / TIMELINE_SLOT_MIN_PX)) };
}

export function lastEventClause(
  kind: "local" | "receive" | "concurrent" | "send" | null,
  detail: string
) {
  if (!kind) return null;
  if (kind === "concurrent") return `Last: ${detail} — concurrent without a shared clock`;
  if (kind === "local") return `Last: local event on ${detail} ticked its clock`;
  if (kind === "send") return `Last: message from ${detail} updated the receiver clock`;
  if (kind === "receive") return `Last: ${detail} (clock jumped past sender)`;
  return null;
}

/** Status mirrors clocks, global order, and the last settled action. */
export function deriveLcStatus(
  clocks: Record<NodeId, number>,
  events: LogEvent[],
  inFlight: number,
  lastClause: string | null
) {
  const clockLine = `Clocks A=${clocks.A} B=${clocks.B} C=${clocks.C}`;
  const order = events.length ? formatOrderForStatus(events) : "none";
  const orderLine = `Global order: ${order}`;
  if (events.length === 0 && inFlight === 0) {
    return `${clockLine} · ${orderLine} — Tap a local event or send a message.`;
  }
  if (inFlight > 0) {
    return `${clockLine} · ${orderLine} · ${inFlight} message${inFlight === 1 ? "" : "s"} in flight`;
  }
  if (lastClause) return `${clockLine} · ${orderLine} — ${lastClause}`;
  return `${clockLine} · ${orderLine}`;
}

function poseFile(pose: NodePose) {
  return `node-${pose}.webp`;
}

function drawBackdrop(ctx: CanvasRenderingContext2D, pack: ArtPack, ww: number, hh: number) {
  const bg = assetByFile(pack, "bg-1-ops.webp");
  if (!bg) return;
  const scale = Math.max(ww / bg.img.width, hh / bg.img.height) * 1.03;
  const dw = bg.img.width * scale;
  const dh = bg.img.height * scale;
  ctx.drawImage(bg.img, (ww - dw) / 2, hh - dh, dw, dh);
}

type NodeLayout = { id: NodeId; x: number; floorY: number; scale: number };

function layoutNodes(pack: ArtPack, ww: number, hh: number): { nodes: NodeLayout[]; bounds: SpriteBounds | null } {
  const idle = assetByFile(pack, poseFile("idle"));
  if (!idle) return { nodes: [], bounds: null };
  const xs = [ww * 0.2, ww * 0.5, ww * 0.8];
  let scale = Math.min((hh * 0.42) / idle.img.height, (ww * 0.22) / idle.img.width);
  let floorY = hh * 0.86;
  const pad = 10;

  for (let attempt = 0; attempt < 12; attempt++) {
    const layouts: NodeLayout[] = NODES.map((id, i) => ({ id, x: xs[i], floorY, scale }));
    const boxes = layouts.map((n) =>
      spriteBounds(idle.img, idle.meta, n.x, n.floorY, n.scale)
    );
    const u = boxes.reduce((acc, b) => unionBounds(acc, b));
    if (u.top >= pad && u.bottom <= hh - pad && u.right - u.left <= ww - pad * 2) {
      return { nodes: layouts, bounds: u };
    }
    scale *= 0.94;
    floorY = hh * 0.84;
  }

  return {
    nodes: NODES.map((id, i) => ({ id, x: xs[i], floorY: hh * 0.84, scale: scale * 0.9 })),
    bounds: null,
  };
}

function drawTimeline(
  ctx: CanvasRenderingContext2D,
  ww: number,
  events: LogEvent[],
  highlight: number | null
) {
  const top = 12;
  const h = 44;
  const pillPad = 10;
  ctx.save();
  ctx.fillStyle = "rgba(6,14,26,0.88)";
  ctx.strokeStyle = "rgba(45,212,191,0.45)";
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.roundRect(pillPad, top, ww - pillPad * 2, h, 8);
  ctx.fill();
  ctx.stroke();

  const sorted = sortEvents(events);
  if (!sorted.length) {
    ctx.fillStyle = "#64748b";
    ctx.font = "600 11px ui-monospace, monospace";
    ctx.textAlign = "center";
    ctx.fillText("timeline fills as events arrive", ww / 2, top + h / 2 + 4);
    ctx.restore();
    return;
  }

  let { innerLeft, innerW, maxVisible } = timelineVisibleCapacity(ww, false);
  if (sorted.length > maxVisible) {
    ({ innerLeft, innerW, maxVisible } = timelineVisibleCapacity(ww, true));
  }
  const hidden = Math.max(0, sorted.length - maxVisible);
  const visible = hidden > 0 ? sorted.slice(-maxVisible) : sorted;
  const step = visible.length > 1 ? innerW / (visible.length - 1) : 0;
  const dotY = top + 16;
  const labelBaseline = top + h - 6;

  if (hidden > 0) {
    ctx.fillStyle = "#94a3b8";
    ctx.font = "600 9px ui-monospace, monospace";
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillText(`+${hidden} earlier`, pillPad + 8, top + h / 2 + 1);
  }

  visible.forEach((ev, i) => {
    const x = visible.length === 1 ? innerLeft + innerW / 2 : innerLeft + step * i;
    const hot = highlight === ev.seq;
    const radius = hot ? 9 : 7;
    ctx.beginPath();
    ctx.arc(x, dotY, radius, 0, Math.PI * 2);
    ctx.fillStyle = hot ? "#5eead4" : "#2dd4bf";
    ctx.fill();
    ctx.strokeStyle = hot ? "#fbbf24" : "rgba(15,23,42,0.6)";
    ctx.lineWidth = hot ? 2 : 1;
    ctx.stroke();
    ctx.fillStyle = "#e2e8f0";
    ctx.font = "bold 9px ui-monospace, monospace";
    ctx.textAlign = "center";
    ctx.textBaseline = "alphabetic";
    ctx.fillText(`${ev.lamport}@${ev.node}`, x, labelBaseline);
    if (i > 0) {
      const prevX = innerLeft + step * (i - 1);
      ctx.strokeStyle = "rgba(148,163,184,0.45)";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(prevX + 8, dotY);
      ctx.lineTo(x - 8, dotY);
      ctx.stroke();
    }
  });
  ctx.restore();
}

function drawClockBadge(
  ctx: CanvasRenderingContext2D,
  x: number,
  headY: number,
  value: number,
  compact: boolean
) {
  const label = `L=${value}`;
  const fontSize = compact ? 10 : 11;
  ctx.font = `bold ${fontSize}px ui-monospace, monospace`;
  const tw = ctx.measureText(label).width;
  const w = tw + 14;
  const h = 20;
  const left = x - w / 2;
  const top = headY - 32;
  ctx.fillStyle = "rgba(6,14,26,0.92)";
  ctx.strokeStyle = "rgba(251,191,36,0.5)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.roundRect(left, top, w, h, 5);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = "#fcd34d";
  ctx.textAlign = "center";
  ctx.fillText(label, x, top + 14);
}

function drawLink(
  ctx: CanvasRenderingContext2D,
  x1: number,
  x2: number,
  y: number,
  strength: number,
  reduced: boolean
) {
  if (strength <= 0.04) return;
  ctx.save();
  ctx.globalAlpha = Math.min(0.9, strength);
  const grad = ctx.createLinearGradient(x1, y, x2, y);
  grad.addColorStop(0, "rgba(45,212,191,0.15)");
  grad.addColorStop(0.5, "rgba(52,211,153,0.8)");
  grad.addColorStop(1, "rgba(45,212,191,0.15)");
  ctx.strokeStyle = grad;
  ctx.lineWidth = 2 + strength * 3;
  ctx.beginPath();
  ctx.moveTo(x1, y);
  ctx.lineTo(x2, y);
  ctx.stroke();
  if (!reduced) {
    const t = Date.now() / 320;
    const px = x1 + (x2 - x1) * ((Math.sin(t) + 1) / 2);
    ctx.fillStyle = "rgba(167,243,208,0.85)";
    ctx.beginPath();
    ctx.arc(px, y + Math.sin(t * 1.4) * 2, 3 + strength * 2, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

export default function LamportClocksDemo() {
  const reduced = useReducedMotion() ?? false;
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const packRef = useRef<ArtPack | null>(null);
  const statusElRef = useRef<HTMLParagraphElement>(null);
  const layoutRef = useRef<{ nodes: NodeLayout[] } | null>(null);
  const clocksRef = useRef<Record<NodeId, number>>({ A: 0, B: 0, C: 0 });
  const eventsRef = useRef<LogEvent[]>([]);
  const seqRef = useRef(0);
  const lastClauseRef = useRef<string | null>(null);
  const lastKindRef = useRef<ReturnType<typeof lastEventClause>>(null);
  const sim = useRef({
    poses: { A: "idle", B: "idle", C: "idle" } as Record<NodeId, NodePose>,
    poseHold: 0,
    messages: [] as MsgFx[],
    pulse: 0,
    flashSeq: null as number | null,
    flashT: 0,
  });
  const [artReady, setArtReady] = useState(false);

  useEffect(() => {
    loadArtPack(SLUG).then((pack) => {
      packRef.current = pack;
      setArtReady(pack.ready);
    });
  }, []);

  const bumpHud = useCallback(() => {
    /* nudge React if we add HUD chrome later; canvas sync runs every paint frame */
  }, []);

  const syncStatus = useCallback((inFlight: number) => {
    const text = deriveLcStatus(
      clocksRef.current,
      eventsRef.current,
      inFlight,
      lastClauseRef.current
    );
    if (statusElRef.current) statusElRef.current.textContent = text;
  }, []);

  const publishCanvas = useCallback(
    (canvas: HTMLCanvasElement, inFlight: number) => {
      const c = clocksRef.current;
      canvas.dataset.dtLcClockA = String(c.A);
      canvas.dataset.dtLcClockB = String(c.B);
      canvas.dataset.dtLcClockC = String(c.C);
      canvas.dataset.dtLcEvents = String(eventsRef.current.length);
      canvas.dataset.dtLcInFlight = String(inFlight);
      canvas.dataset.dtLcOrder = formatOrderForStatus(eventsRef.current);
      canvas.dataset.dtLcStatus = deriveLcStatus(c, eventsRef.current, inFlight, lastClauseRef.current);
      canvas.dataset.dtLcLastKind = lastKindRef.current ?? "";
    },
    []
  );

  const paint = useCallback(() => {
    const canvas = canvasRef.current;
    const pack = packRef.current;
    if (!canvas || !pack?.ready) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const dpr = getCanvasDpr();
    const ww = canvas.clientWidth;
    const hh = canvas.clientHeight;
    if (ww < 8 || hh < 8) return;

    canvas.width = Math.round(ww * dpr);
    canvas.height = Math.round(hh * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, ww, hh);

    drawBackdrop(ctx, pack, ww, hh);
    const layout = layoutNodes(pack, ww, hh);
    layoutRef.current = layout;
    const compact = ww < 390;

    drawTimeline(ctx, ww, eventsRef.current, sim.current.flashSeq);

    const n0 = layout.nodes[0];
    const linkY = n0 ? n0.floorY - n0.scale * 80 : hh * 0.55;
    const pos = (id: NodeId) => layout.nodes.find((n) => n.id === id)!;
    drawLink(ctx, pos("A").x, pos("B").x, linkY, 0.35, reduced);
    drawLink(ctx, pos("B").x, pos("C").x, linkY, 0.35, reduced);
    drawLink(ctx, pos("A").x, pos("C").x, linkY, 0.18, reduced);

    const s = sim.current;
    let union: SpriteBounds | null = null;
    for (const node of layout.nodes) {
      const pose = s.poses[node.id];
      const file = poseFile(pose);
      const asset = assetByFile(pack, file) ?? assetByFile(pack, poseFile("idle"));
      if (!asset) continue;
      drawSprite(ctx, asset.img, asset.meta, node.x, node.floorY, node.scale);
      const box = spriteBounds(asset.img, asset.meta, node.x, node.floorY, node.scale);
      union = union ? unionBounds(union, box) : box;
      drawClockBadge(ctx, node.x, box.top, clocksRef.current[node.id], compact);
    }

    const envFx = assetByFile(pack, "fx-envelope.webp");
    for (const msg of s.messages) {
      if (!envFx || msg.settled) continue;
      const from = pos(msg.from);
      const to = pos(msg.to);
      const t = Math.max(0, Math.min(1, msg.t));
      const x = from.x + (to.x - from.x) * t;
      const y = linkY - 18 + Math.sin(t * Math.PI) * 12;
      ctx.save();
      ctx.globalAlpha = 0.95;
      drawSprite(ctx, envFx.img, envFx.meta, x, y, layout.nodes[0].scale * 0.35);
      ctx.restore();
    }

    if (s.flashT > 0 && s.flashSeq !== null) {
      const ring = assetByFile(pack, "fx-tick-ring.webp");
      const ev = eventsRef.current.find((e) => e.seq === s.flashSeq);
      if (ring && ev) {
        const n = pos(ev.node);
        ctx.save();
        ctx.globalAlpha = Math.min(1, s.flashT) * 0.65;
        drawSprite(ctx, ring.img, ring.meta, n.x, n.floorY - 40, layout.nodes[0].scale * 0.55);
        ctx.restore();
      }
    }

    reportStageCharacterMetrics(canvas, union, ww, hh);

    const flying = s.messages.filter((m) => !m.settled).length;
    publishCanvas(canvas, flying);
    syncStatus(flying);
  }, [publishCanvas, reduced, syncStatus]);

  const settleMessage = useCallback(
    (msg: MsgFx) => {
      const clocks = clocksRef.current;
      const newTs = lamportOnReceive(clocks[msg.to], msg.sentTs);
      clocks[msg.to] = newTs;
      seqRef.current += 1;
      eventsRef.current.push({
        seq: seqRef.current,
        node: msg.to,
        lamport: newTs,
        kind: "receive",
      });
      sim.current.poses[msg.to] = "receive";
      sim.current.poseHold = 22;
      sim.current.flashSeq = seqRef.current;
      sim.current.flashT = 1;
      lastClauseRef.current = lastEventClause(
        "receive",
        `${newTs}@${msg.to} happened-after ${msg.sentTs}@${msg.from}`
      );
      lastKindRef.current = lastClauseRef.current;
      bumpHud();
    },
    [bumpHud]
  );

  const emitLocal = useCallback(
    (node: NodeId) => {
      const clocks = clocksRef.current;
      const ts = lamportOnLocal(clocks[node]);
      clocks[node] = ts;
      seqRef.current += 1;
      eventsRef.current.push({ seq: seqRef.current, node, lamport: ts, kind: "local" });
      sim.current.poses[node] = "emit";
      sim.current.poseHold = 20;
      sim.current.flashSeq = seqRef.current;
      sim.current.flashT = 1;

      const sameTs = eventsRef.current.filter((e) => e.lamport === ts);
      if (sameTs.length > 1) {
        const peers = sameTs.map((e) => `${e.lamport}@${e.node}`).join(" and ");
        lastClauseRef.current = lastEventClause("concurrent", peers);
      } else {
        lastClauseRef.current = lastEventClause("local", node);
      }
      lastKindRef.current = lastClauseRef.current;
      bumpHud();
      paint();
    },
    [bumpHud, paint]
  );

  const sendMessage = useCallback(
    (from: NodeId, to: NodeId) => {
      if (from === to) return;
      const clocks = clocksRef.current;
      const sentTs = lamportOnLocal(clocks[from]);
      clocks[from] = sentTs;
      seqRef.current += 1;
      eventsRef.current.push({ seq: seqRef.current, node: from, lamport: sentTs, kind: "local" });
      sim.current.poses[from] = "emit";
      sim.current.poseHold = 18;
      sim.current.messages.push({ from, to, sentTs, t: 0, settled: false });
      lastClauseRef.current = lastEventClause("send", `${from}→${to}`);
      lastKindRef.current = lastClauseRef.current;
      bumpHud();
      paint();
    },
    [bumpHud, paint]
  );

  const resetSim = useCallback(() => {
    clocksRef.current = { A: 0, B: 0, C: 0 };
    eventsRef.current = [];
    seqRef.current = 0;
    lastClauseRef.current = null;
    lastKindRef.current = null;
    sim.current = {
      poses: { A: "idle", B: "idle", C: "idle" },
      poseHold: 0,
      messages: [],
      pulse: 0,
      flashSeq: null,
      flashT: 0,
    };
    bumpHud();
    paint();
  }, [bumpHud, paint]);

  useEffect(() => {
    if (!artReady) return;
    let raf = 0;
    const tick = () => {
      const s = sim.current;
      const step = reduced ? 0.045 : 0.028;
      s.pulse += step;
      if (s.poseHold > 0) {
        s.poseHold -= 1;
        if (s.poseHold === 0) {
          for (const id of NODES) {
            if (s.poses[id] !== "idle") s.poses[id] = "tick";
          }
          s.poseHold = 10;
        }
      } else {
        for (const id of NODES) {
          if (s.poses[id] === "tick") s.poses[id] = "idle";
        }
      }
      if (s.flashT > 0) s.flashT = Math.max(0, s.flashT - step * 1.8);

      for (const msg of s.messages) {
        msg.t += step * 1.05;
        if (!msg.settled && msg.t >= 0.92) {
          msg.settled = true;
          settleMessage(msg);
        }
      }
      s.messages = s.messages.filter((m) => m.t < 1.05);
      paint();
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    const ro = new ResizeObserver(() => paint());
    if (canvasRef.current) ro.observe(canvasRef.current);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
    };
  }, [artReady, paint, reduced, settleMessage]);

  return (
    <div className="dt-demo-root lc">
      <div className="lc-controls" role="group" aria-label="Lamport clock events">
        <div className="lc-actions">
          {NODES.map((n) => (
            <button key={n} type="button" onClick={() => emitLocal(n)}>
              Local event {n}
            </button>
          ))}
        </div>
        <div className="lc-actions lc-actions--send">
          <button type="button" onClick={() => sendMessage("A", "B")}>
            Send A → B
          </button>
          <button type="button" onClick={() => sendMessage("B", "C")}>
            Send B → C
          </button>
          <button type="button" className="secondary" onClick={resetSim}>
            Reset timeline
          </button>
        </div>
      </div>
      <p className="lc-status" ref={statusElRef} aria-live="polite" />
      <canvas
        ref={canvasRef}
        className="lc-canvas"
        aria-label="Three nodes exchanging logical timestamps"
      />
      <style>{`${demoChromeCss}
        .lc { display: flex; flex-direction: column; gap: 0.55rem; --demo-accent: #2dd4bf; }
        .lc-controls { padding: 0.65rem 0.75rem; border-radius: 14px; background: rgba(2,8,18,0.72); border: 1px solid rgba(45,212,191,0.35); display: flex; flex-direction: column; gap: 0.5rem; }
        .lc-actions { display: flex; flex-wrap: wrap; gap: 0.45rem; }
        .lc-actions button { flex: 1 1 calc(33% - 0.45rem); min-height: 44px; padding: 0.5rem 0.55rem; border-radius: 10px; border: 1px solid rgba(45,212,191,0.45); background: rgba(15,23,42,0.85); color: #f0fdfa; font-size: 0.85rem; cursor: pointer; }
        .lc-actions--send button { flex: 1 1 calc(50% - 0.45rem); }
        .lc-actions button.secondary { flex: 1 1 100%; border-color: rgba(148,163,184,0.35); color: #cbd5e1; }
        .lc-status { margin: 0; font-size: 0.86rem; line-height: 1.35; color: #cbd5e1; min-height: calc(2 * 1.35em); }
        .lc-canvas { width: 100%; max-width: 100%; height: min(46vw, 380px); min-height: 260px; border-radius: 18px; border: 2px solid rgba(45,212,191,0.4); box-shadow: 0 24px 64px rgba(15,23,42,0.35); background: #020617; touch-action: manipulation; }
        @media (max-width: 559px) {
          .lc-actions button { flex: 1 1 calc(50% - 0.45rem); font-size: 0.8rem; }
          .lc-status { font-size: 0.8rem; min-height: calc(3 * 1.35em); }
          .lc-canvas { height: min(56vw, 260px); min-height: 220px; }
        }
      `}</style>
    </div>
  );
}