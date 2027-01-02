import { useCallback, useEffect, useRef, useState } from "react";
import { useReducedMotion } from "motion/react";
import { demoChromeCss } from "./demo-chrome";
import { getCanvasDpr } from "../lib/canvas-dpr";
import {
  canHoldElection as canHoldElectionCore,
  countLeaders as countLeadersCore,
  pickElectionWinner as pickElectionWinnerCore,
} from "../lib/leader-election-sim.mjs";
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

const SLUG = "leader-election";
const CLUSTER_SIZE = 3;
const QUORUM = 2;
type NodeId = "A" | "B" | "C";
const NODES: NodeId[] = ["A", "B", "C"];
export type LeMode = "chaos" | "election";

export type NodeState = {
  id: NodeId;
  alive: boolean;
  isLeader: boolean;
};

function pickElectionWinner(nodes: NodeState[]): NodeId | null {
  return pickElectionWinnerCore(nodes);
}

function countLeaders(nodes: NodeState[]) {
  return countLeadersCore(nodes);
}

function canHoldElection(nodes: NodeState[]) {
  return canHoldElectionCore(nodes);
}

export function lastActionClause(
  kind:
    | "split"
    | "ok-write"
    | "elected"
    | "chaos"
    | "crash"
    | "failover"
    | "no-quorum"
    | "no-survivors"
    | "crash-no-quorum"
    | null,
  detail: string
) {
  if (!kind) return null;
  if (kind === "split") return `Last: ${detail} — split brain on the write path`;
  if (kind === "ok-write") return `Last: write committed through leader ${detail}`;
  if (kind === "elected") return `Last: term ${detail} — majority elected one coordinator`;
  if (kind === "chaos") return `Last: ${detail} declared itself leader without a vote`;
  if (kind === "crash") return `Last: leader ${detail} stopped heartbeating`;
  if (kind === "crash-no-quorum")
    return `Last: leader ${detail} crashed — not enough survivors to elect; reset cluster`;
  if (kind === "failover") return `Last: failover — ${detail} became leader after crash`;
  if (kind === "no-quorum") return `Last: no quorum — need ${QUORUM} of ${CLUSTER_SIZE} replicas to elect`;
  if (kind === "no-survivors") return `Last: cluster down — no survivors left`;
  return null;
}

export type LeFlightPhase = "none" | "ballots" | "write";

export function deriveLeStatus(
  mode: LeMode,
  term: number,
  nodes: NodeState[],
  okWrites: number,
  conflicts: number,
  flight: LeFlightPhase,
  lastClause: string | null
) {
  const leaders = countLeaders(nodes);
  const modeLabel = mode === "chaos" ? "Chaos (no election)" : "Leader election";
  const counters = `Leaders ${leaders} · Term ${term} · OK ${okWrites} · Conflicts ${conflicts}`;
  if (flight === "ballots") {
    return `${modeLabel} · ${counters} · Ballots in flight`;
  }
  if (flight === "write") {
    return `${modeLabel} · ${counters} · Write in flight`;
  }
  if (lastClause) return `${modeLabel} · ${counters} — ${lastClause}`;
  if (mode === "chaos") {
    return `${modeLabel} · ${counters} — Self-promote replicas or issue a write.`;
  }
  return `${modeLabel} · ${counters} — Run an election, then route writes to the leader.`;
}

type BallotFx = { from: NodeId; t: number };
type WriteFx = { t: number; chaos: boolean; leaderIds: NodeId[] };

function poseFor(node: NodeState, campaigning: boolean): string {
  if (!node.alive) return "server-idle.webp";
  if (campaigning && !node.isLeader) return "server-campaign.webp";
  if (node.isLeader) return "server-leader.webp";
  return "server-idle.webp";
}

/** Y anchor for name tag — just above visible head/crown, not empty sprite padding. */
function headLabelY(bounds: SpriteBounds, leader: boolean): number {
  const h = bounds.bottom - bounds.top;
  const crownLift = leader ? h * 0.1 : 0;
  return bounds.top + h * 0.14 - crownLift;
}

const BALLOT_CARD_W = 26;
const BALLOT_CARD_H = 18;

/** Ballot path bulges downward so arcs stay below the replica name tags. */
function ballotArcPoint(
  fromX: number,
  fromY: number,
  toX: number,
  toY: number,
  t: number
): { x: number; y: number } {
  const cpX = (fromX + toX) / 2;
  const lift = Math.max(28, Math.abs(toX - fromX) * 0.22);
  const cpY = Math.max(fromY, toY) + lift;
  const u = 1 - t;
  return {
    x: u * u * fromX + 2 * u * t * cpX + t * t * toX,
    y: u * u * fromY + 2 * u * t * cpY + t * t * toY,
  };
}

/** Y on the server torso where ballots attach — under the label band. */
function ballotAttachY(floorY: number, scale: number): number {
  return floorY - scale * 118;
}

function labelBandBottom(headY: number): number {
  const boxH = 18;
  return headY - boxH - 4;
}

function measureCanvasFill(canvas: HTMLCanvasElement, wrap: HTMLDivElement): number {
  const cRect = canvas.getBoundingClientRect();
  const wRect = wrap.getBoundingClientRect();
  const demo = wrap.closest("#dt-demo") ?? wrap.parentElement;
  const dRect = demo?.getBoundingClientRect();
  const targetW = dRect && dRect.width > 0 ? dRect.width : wRect.width;
  const targetH = wRect.height > 0 ? wRect.height : 1;
  const fillW = targetW > 0 ? cRect.width / targetW : 0;
  const fillH = wRect.height > 0 ? cRect.height / targetH : 0;
  return Math.min(fillW, fillH);
}

function drawBackdropCover(ctx: CanvasRenderingContext2D, pack: ArtPack, ww: number, hh: number) {
  const bg = assetByFile(pack, "bg-1-scene.webp");
  if (!bg) {
    const g = ctx.createLinearGradient(0, 0, 0, hh);
    g.addColorStop(0, "#1e293b");
    g.addColorStop(1, "#0f172a");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, ww, hh);
    return;
  }
  const scale = Math.max(ww / bg.img.width, hh / bg.img.height) * 1.02;
  const dw = bg.img.width * scale;
  const dh = bg.img.height * scale;
  ctx.drawImage(bg.img, (ww - dw) / 2, (hh - dh) / 2, dw, dh);
}

type NodeLayout = { id: NodeId; x: number; floorY: number; scale: number };

function layoutNodes(pack: ArtPack, ww: number, hh: number): { nodes: NodeLayout[]; bounds: SpriteBounds | null } {
  const idle = assetByFile(pack, "server-idle.webp");
  if (!idle) return { nodes: [], bounds: null };
  const xs = [ww * 0.22, ww * 0.5, ww * 0.78];
  let scale = Math.min((hh * 0.55) / idle.img.height, (ww * 0.3) / idle.img.width);
  let floorY = hh * 0.84;
  const pad = 8;
  for (let attempt = 0; attempt < 14; attempt++) {
    const layouts = NODES.map((id, i) => ({ id, x: xs[i], floorY, scale }));
    const boxes = layouts.map((n) => spriteBounds(idle.img, idle.meta, n.x, n.floorY, n.scale));
    const u = boxes.reduce((acc, b) => unionBounds(acc, b));
    if (u.top >= pad && u.bottom <= hh - pad && u.right - u.left <= ww - pad * 2) {
      return { nodes: layouts, bounds: u };
    }
    scale *= 0.93;
    floorY = hh * 0.86;
  }
  return {
    nodes: NODES.map((id, i) => ({ id, x: xs[i], floorY: hh * 0.86, scale: scale * 0.88 })),
    bounds: null,
  };
}

function drawNodeLabel(
  ctx: CanvasRenderingContext2D,
  x: number,
  aboveY: number,
  id: NodeId,
  opts: { leader?: boolean; offline?: boolean }
) {
  ctx.font = "bold 12px ui-monospace, monospace";
  const label = opts.offline ? `${id} offline` : opts.leader ? `● ${id} leader` : id;
  const tw = ctx.measureText(label).width;
  const boxH = 18;
  const left = x - tw / 2 - 7;
  const top = aboveY - boxH - 4;
  ctx.fillStyle = opts.offline ? "rgba(15,23,42,0.95)" : "rgba(6,14,26,0.92)";
  ctx.beginPath();
  ctx.roundRect(left, top, tw + 14, boxH, 5);
  ctx.fill();
  ctx.strokeStyle = opts.offline
    ? "rgba(248,113,113,0.55)"
    : opts.leader
      ? "rgba(251,191,36,0.65)"
      : "rgba(148,163,184,0.4)";
  ctx.stroke();
  ctx.fillStyle = opts.offline ? "#fca5a5" : opts.leader ? "#fde68a" : "#e2e8f0";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(label, x, top + boxH / 2);
  ctx.textBaseline = "alphabetic";
}

function drawBallotCard(ctx: CanvasRenderingContext2D, x: number, y: number, pack: ArtPack) {
  const ballotFx = assetByFile(pack, "fx-ballot.webp");
  if (ballotFx) {
    const scale = BALLOT_CARD_W / ballotFx.img.width;
    drawSprite(ctx, ballotFx.img, ballotFx.meta, x, y, scale);
    return;
  }
  const w = BALLOT_CARD_W;
  const h = BALLOT_CARD_H;
  ctx.save();
  ctx.translate(x, y);
  ctx.fillStyle = "#fef3c7";
  ctx.strokeStyle = "#b45309";
  ctx.lineWidth = 2;
  ctx.shadowColor = "rgba(0,0,0,0.35)";
  ctx.shadowBlur = 4;
  ctx.shadowOffsetY = 2;
  ctx.beginPath();
  ctx.roundRect(-w / 2, -h / 2, w, h, 4);
  ctx.fill();
  ctx.stroke();
  ctx.shadowBlur = 0;
  ctx.strokeStyle = "#15803d";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(-w * 0.12, 1);
  ctx.lineTo(-w * 0.02, h * 0.2);
  ctx.lineTo(w * 0.18, -h * 0.15);
  ctx.stroke();
  ctx.restore();
}

function drawBallotArc(
  ctx: CanvasRenderingContext2D,
  fromX: number,
  fromY: number,
  toX: number,
  toY: number,
  progress: number
) {
  const cpX = (fromX + toX) / 2;
  const lift = Math.max(28, Math.abs(toX - fromX) * 0.22);
  const cpY = Math.max(fromY, toY) + lift;
  ctx.save();
  ctx.strokeStyle = "rgba(251,191,36,0.28)";
  ctx.lineWidth = 2;
  ctx.setLineDash([5, 6]);
  ctx.beginPath();
  ctx.moveTo(fromX, fromY);
  ctx.quadraticCurveTo(cpX, cpY, toX, toY);
  ctx.stroke();
  if (progress > 0.02) {
    const endT = Math.min(progress, 1);
    ctx.setLineDash([]);
    ctx.strokeStyle = "rgba(251,191,36,0.55)";
    ctx.beginPath();
    ctx.moveTo(fromX, fromY);
    const steps = Math.max(8, Math.floor(endT * 24));
    for (let i = 0; i <= steps; i++) {
      const t = (i / steps) * endT;
      const p = ballotArcPoint(fromX, fromY, toX, toY, t);
      if (i === 0) ctx.moveTo(p.x, p.y);
      else ctx.lineTo(p.x, p.y);
    }
    ctx.stroke();
  }
  ctx.restore();
}

function drawWritePacket(
  ctx: CanvasRenderingContext2D,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  t: number,
  chaos: boolean
) {
  const px = x0 + (x1 - x0) * t;
  const py = y0 + (y1 - y0) * t;
  const accent = chaos ? "#f87171" : "#4ade80";
  const trail = chaos ? "rgba(248,113,113,0.35)" : "rgba(74,222,128,0.35)";
  ctx.save();
  ctx.setLineDash([6, 6]);
  ctx.lineWidth = 2;
  ctx.strokeStyle = trail;
  ctx.beginPath();
  ctx.moveTo(x0, y0);
  ctx.lineTo(px, py);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.fillStyle = accent;
  ctx.shadowColor = accent;
  ctx.shadowBlur = chaos ? 10 : 6;
  ctx.beginPath();
  ctx.roundRect(px - 7, py - 5, 14, 10, 3);
  ctx.fill();
  ctx.fillStyle = chaos ? "#450a0a" : "#052e16";
  ctx.font = "bold 9px ui-monospace, monospace";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.shadowBlur = 0;
  ctx.fillText(chaos ? "!" : "W", px, py);
  ctx.restore();
}

function drawHeartbeat(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  phase: number,
  strength: number,
  reduced: boolean
) {
  if (strength <= 0) return;
  const r = 12 + (reduced ? 0 : Math.sin(phase * 3) * 4) + strength * 18;
  ctx.save();
  ctx.globalAlpha = 0.25 + strength * 0.35;
  ctx.strokeStyle = "#34d399";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
}

export default function LeaderElectionDemo() {
  const reduced = useReducedMotion() ?? false;
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const packRef = useRef<ArtPack | null>(null);
  const statusElRef = useRef<HTMLParagraphElement>(null);
  const runElectionBtnRef = useRef<HTMLButtonElement>(null);
  const resetClusterBtnRef = useRef<HTMLButtonElement>(null);
  const layoutRef = useRef<NodeLayout[]>([]);
  const sizeRef = useRef({ w: 0, h: 0, dpr: 1 });
  const [mode, setMode] = useState<LeMode>("chaos");
  const [uiEpoch, setUiEpoch] = useState(0);
  const [artReady, setArtReady] = useState(false);
  const termRef = useRef(1);
  const nodesRef = useRef<NodeState[]>(NODES.map((id) => ({ id, alive: true, isLeader: false })));
  const okRef = useRef(0);
  const conflictsRef = useRef(0);
  const lastClauseRef = useRef<string | null>(null);
  const pendingFailoverRef = useRef(false);
  const sim = useRef({
    campaignT: 0,
    campaignActive: false,
    ballots: [] as BallotFx[],
    writeFx: null as WriteFx | null,
    crashFlashT: 0,
    crashFlashId: null as NodeId | null,
    splitPulse: 0,
    pulse: 0,
    idleBob: 0,
  });

  const bumpUi = useCallback(() => setUiEpoch((n) => n + 1), []);

  useEffect(() => {
    loadArtPack(SLUG).then((pack) => {
      packRef.current = pack;
      setArtReady(pack.ready);
    });
  }, []);

  const flightPhase = useCallback((): LeFlightPhase => {
    const s = sim.current;
    if (s.campaignActive) return "ballots";
    if (s.writeFx && s.writeFx.t < 1) return "write";
    return "none";
  }, []);

  const syncStatus = useCallback(() => {
    const text = deriveLeStatus(
      mode,
      termRef.current,
      nodesRef.current,
      okRef.current,
      conflictsRef.current,
      flightPhase(),
      lastClauseRef.current
    );
    if (statusElRef.current) statusElRef.current.textContent = text;
  }, [mode, flightPhase]);

  const publishCanvas = useCallback(
    (canvas: HTMLCanvasElement, fillRatio: number) => {
      const leaders = countLeaders(nodesRef.current);
      const flight = flightPhase();
      canvas.dataset.dtLeMode = mode === "chaos" ? "chaos" : "election";
      canvas.dataset.dtLeLeaders = String(leaders);
      canvas.dataset.dtLeTerm = String(termRef.current);
      canvas.dataset.dtLeOk = String(okRef.current);
      canvas.dataset.dtLeConflicts = String(conflictsRef.current);
      canvas.dataset.dtLeFlight = flight;
      canvas.dataset.dtLeInFlight = flight === "none" ? "0" : "1";
      canvas.dataset.dtLeCanvasFill = fillRatio.toFixed(3);
      canvas.dataset.dtLeStatus = deriveLeStatus(
        mode,
        termRef.current,
        nodesRef.current,
        okRef.current,
        conflictsRef.current,
        flight,
        lastClauseRef.current
      );
    },
    [mode, flightPhase]
  );

  const syncCanvasSize = useCallback(() => {
    const wrap = wrapRef.current;
    const canvas = canvasRef.current;
    if (!wrap || !canvas) return null;
    const rect = wrap.getBoundingClientRect();
    const ww = Math.max(8, Math.floor(rect.width));
    const hh = Math.max(8, Math.floor(rect.height));
    const dpr = getCanvasDpr();
    if (sizeRef.current.w !== ww || sizeRef.current.h !== hh || sizeRef.current.dpr !== dpr) {
      sizeRef.current = { w: ww, h: hh, dpr };
      canvas.width = Math.round(ww * dpr);
      canvas.height = Math.round(hh * dpr);
      const ctx = canvas.getContext("2d");
      ctx?.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
    const fillRatio = measureCanvasFill(canvas, wrap);
    return { ww, hh, fillRatio };
  }, []);

  const paint = useCallback(() => {
    const canvas = canvasRef.current;
    const pack = packRef.current;
    if (!canvas) return;
    const sized = syncCanvasSize();
    if (!sized) return;
    const { ww, hh, fillRatio } = sized;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.clearRect(0, 0, ww, hh);

    if (!pack?.ready) {
      ctx.fillStyle = "#0f172a";
      ctx.fillRect(0, 0, ww, hh);
      reportStageCharacterMetrics(canvas, null, ww, hh);
      publishCanvas(canvas, fillRatio);
      return;
    }

    drawBackdropCover(ctx, pack, ww, hh);
    const layout = layoutNodes(pack, ww, hh);
    layoutRef.current = layout.nodes;
    const leaders = countLeaders(nodesRef.current);
    let union: SpriteBounds | null = null;
    const s = sim.current;
    const candidate = pickElectionWinner(nodesRef.current);

    type NodePaint = { layout: NodeLayout; state: NodeState; bounds: SpriteBounds; floorBob: number };
    const painted: NodePaint[] = [];
    const labelDraws: Array<() => void> = [];
    let maxLabelBottom = 0;

    for (const n of layout.nodes) {
      const state = nodesRef.current.find((st) => st.id === n.id)!;
      const campaigning = s.campaignActive && state.alive && n.id !== candidate;
      const bob = reduced ? 0 : Math.sin(s.idleBob + n.x * 0.02) * 1.5;
      const file = poseFor(state, campaigning);
      const asset = assetByFile(pack, file) ?? assetByFile(pack, "server-idle.webp");
      if (!asset) continue;
      const floorBob = n.floorY + bob;
      ctx.save();
      if (!state.alive) {
        ctx.filter = "brightness(0.42) saturate(0.35)";
      }
      if (s.crashFlashId === n.id && s.crashFlashT > 0) {
        ctx.globalAlpha = 0.55 + (s.crashFlashT % 6) * 0.08;
      }
      const spriteOpts = !state.alive ? { squashY: 0.86, alpha: 1 } : undefined;
      drawSprite(ctx, asset.img, asset.meta, n.x, floorBob, n.scale, spriteOpts);
      ctx.restore();
      const b = spriteBounds(asset.img, asset.meta, n.x, floorBob, n.scale, {
        squashY: !state.alive ? 0.86 : 1,
      });
      union = union ? unionBounds(union, b) : b;
      const leaderAlive = state.isLeader && state.alive;
      const headY = headLabelY(b, leaderAlive);
      maxLabelBottom = Math.max(maxLabelBottom, labelBandBottom(headY));
      labelDraws.push(() => {
        drawNodeLabel(ctx, n.x, headY, n.id, {
          leader: leaderAlive,
          offline: !state.alive,
        });
      });
      painted.push({ layout: n, state, bounds: b, floorBob });
    }

    for (const { layout: n, state } of painted) {
      if (state.alive && state.isLeader) {
        const hbY = n.floorY - n.scale * 92;
        drawHeartbeat(ctx, n.x, hbY, s.pulse + n.x * 0.01, 1, reduced);
      }
    }

    const ballotFloorY = maxLabelBottom + 12;
    if (s.campaignActive && candidate) {
      const target = layout.nodes.find((n) => n.id === candidate);
      if (target) {
        const toY = Math.max(ballotAttachY(target.floorY, target.scale), ballotFloorY);
        for (const b of s.ballots) {
          const from = layout.nodes.find((n) => n.id === b.from);
          if (!from) continue;
          const t = Math.min(1, Math.max(0, b.t));
          if (t < 0.04 || t > 0.96) continue;
          const fromY = Math.max(ballotAttachY(from.floorY, from.scale), ballotFloorY);
          drawBallotArc(ctx, from.x, fromY, target.x, toY, t);
          const p = ballotArcPoint(from.x, fromY, target.x, toY, t);
          drawBallotCard(ctx, p.x, p.y, pack);
        }
      }
    }

    if (s.writeFx) {
      const wf = s.writeFx;
      const t = Math.min(1, wf.t);
      const clientX = Math.max(18, ww * 0.06);
      const clientY = hh * 0.22;
      for (const lid of wf.leaderIds) {
        const ln = layout.nodes.find((n) => n.id === lid);
        if (!ln) continue;
        const targetY = ln.floorY - ln.scale * 85;
        drawWritePacket(ctx, clientX, clientY, ln.x, targetY, t, wf.chaos);
      }
      if (!wf.leaderIds.length) {
        drawWritePacket(ctx, clientX, clientY, ww * 0.5, hh * 0.5, t, true);
      }
    }

    if (leaders > 1) {
      const splitFx = assetByFile(pack, "fx-split.webp");
      s.splitPulse = reduced ? 1 : 0.86 + Math.sin(s.pulse * 2) * 0.1;
      const leaderLayouts = layout.nodes.filter((n) =>
        nodesRef.current.some((st) => st.id === n.id && st.alive && st.isLeader)
      );
      const cx =
        leaderLayouts.reduce((acc, n) => acc + n.x, 0) / Math.max(1, leaderLayouts.length);
      const nodeScale = layout.nodes[0]?.scale ?? 1;
      const splitY = hh * 0.14;
      if (splitFx) {
        ctx.save();
        ctx.globalAlpha = s.splitPulse;
        const fxScale = Math.min(0.62, (nodeScale * 70) / splitFx.img.height);
        drawSprite(ctx, splitFx.img, splitFx.meta, cx, splitY, fxScale);
        ctx.restore();
      }
      ctx.save();
      ctx.globalAlpha = 0.22 + s.splitPulse * 0.3;
      ctx.strokeStyle = "#f87171";
      ctx.lineWidth = 3;
      ctx.setLineDash([10, 8]);
      ctx.beginPath();
      ctx.arc(cx, splitY, nodeScale * 38, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    } else if (s.splitPulse > 0) {
      s.splitPulse *= 0.88;
    }

    for (const drawLabel of labelDraws) drawLabel();

    reportStageCharacterMetrics(canvas, union, ww, hh);
    publishCanvas(canvas, fillRatio);
    syncStatus();
  }, [publishCanvas, reduced, syncCanvasSize, syncStatus]);

  const finishElection = useCallback(() => {
    const winner = pickElectionWinner(nodesRef.current);
    nodesRef.current = nodesRef.current.map((n) => ({
      ...n,
      isLeader: Boolean(winner && n.alive && n.id === winner),
    }));
    sim.current.campaignActive = false;
    sim.current.campaignT = 0;
    sim.current.ballots = [];
    const alive = nodesRef.current.filter((n) => n.alive).length;
    if (!winner) {
      lastClauseRef.current =
        alive === 0
          ? lastActionClause("no-survivors", "")
          : lastActionClause("no-quorum", "");
      pendingFailoverRef.current = false;
    } else if (pendingFailoverRef.current) {
      lastClauseRef.current = lastActionClause("failover", winner);
      pendingFailoverRef.current = false;
    } else {
      lastClauseRef.current = lastActionClause("elected", String(termRef.current));
    }
    bumpUi();
    paint();
    requestAnimationFrame(() => {
      if (mode === "election") runElectionBtnRef.current?.focus();
    });
  }, [bumpUi, mode, paint]);

  const runElection = useCallback(() => {
    if (mode !== "election" || !canHoldElection(nodesRef.current)) return;
    termRef.current += 1;
    nodesRef.current = nodesRef.current.map((n) => ({ ...n, isLeader: false }));
    const candidate = pickElectionWinner(nodesRef.current);
    const alive = nodesRef.current.filter((n) => n.alive);
    sim.current.campaignActive = true;
    sim.current.campaignT = reduced ? 14 : 62;
    sim.current.ballots = alive.map((n) => ({ from: n.id, t: 0 }));
    lastClauseRef.current = null;
    bumpUi();
    paint();
  }, [mode, reduced, bumpUi, paint]);

  const selfPromoteAll = useCallback(() => {
    if (mode !== "chaos") return;
    nodesRef.current = nodesRef.current.map((n) => ({
      ...n,
      isLeader: n.alive,
    }));
    lastClauseRef.current = lastActionClause("chaos", "Every live replica");
    bumpUi();
    paint();
  }, [mode, bumpUi, paint]);

  const clientWrite = useCallback(() => {
    const leaders = nodesRef.current.filter((n) => n.alive && n.isLeader);
    sim.current.writeFx = {
      t: 0,
      chaos: leaders.length > 1,
      leaderIds: leaders.length ? leaders.map((n) => n.id) : [],
    };
    if (!leaders.length) {
      lastClauseRef.current = "Last: write rejected — no leader to serialize mutations";
      bumpUi();
      paint();
      return;
    }
    if (leaders.length > 1) {
      conflictsRef.current += 1;
      const ids = leaders.map((n) => n.id).join(",");
      lastClauseRef.current = lastActionClause("split", `leaders ${ids}`);
    } else {
      okRef.current += 1;
      lastClauseRef.current = lastActionClause("ok-write", leaders[0].id);
    }
    bumpUi();
    paint();
  }, [bumpUi, paint]);

  const crashLeader = useCallback(() => {
    const leader = nodesRef.current.find((n) => n.alive && n.isLeader);
    if (!leader) return;
    const id = leader.id;
    nodesRef.current = nodesRef.current.map((n) =>
      n.id === id ? { ...n, alive: false, isLeader: false } : n
    );
    sim.current.crashFlashId = id;
    sim.current.crashFlashT = reduced ? 6 : 28;
    pendingFailoverRef.current = true;
    const survivors = nodesRef.current.filter((n) => n.alive).length;
    lastClauseRef.current =
      survivors < QUORUM
        ? lastActionClause("crash-no-quorum", id)
        : lastActionClause("crash", id);
    bumpUi();
    paint();
    requestAnimationFrame(() => {
      const survivorsLeft = nodesRef.current.filter((n) => n.alive).length;
      if (survivorsLeft < QUORUM) resetClusterBtnRef.current?.focus();
      else runElectionBtnRef.current?.focus();
    });
  }, [reduced, bumpUi, paint]);

  const resetCluster = useCallback(() => {
    termRef.current = 1;
    okRef.current = 0;
    conflictsRef.current = 0;
    lastClauseRef.current = null;
    pendingFailoverRef.current = false;
    nodesRef.current = NODES.map((id) => ({ id, alive: true, isLeader: false }));
    sim.current = {
      campaignT: 0,
      campaignActive: false,
      ballots: [],
      writeFx: null,
      crashFlashT: 0,
      crashFlashId: null,
      splitPulse: 0,
      pulse: 0,
      idleBob: 0,
    };
    bumpUi();
    paint();
  }, [bumpUi, paint]);

  useEffect(() => {
    if (!artReady) return;
    let raf = 0;
    const step = reduced ? 0.045 : 0.028;
    const tick = () => {
      const s = sim.current;
      s.pulse += step;
      s.idleBob += step * 0.9;
      if (s.campaignActive) {
        for (const b of s.ballots) b.t += step * 0.95;
        s.campaignT -= 1;
        if (s.campaignT <= 0) finishElection();
      }
      if (s.writeFx) {
        s.writeFx.t += step * 1.4;
        if (s.writeFx.t >= 1) s.writeFx = null;
      }
      if (s.crashFlashT > 0) s.crashFlashT -= 1;
      paint();
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    const ro = new ResizeObserver(() => paint());
    if (wrapRef.current) ro.observe(wrapRef.current);
    paint();
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
    };
  }, [artReady, paint, reduced, finishElection]);

  useEffect(() => {
    resetCluster();
  }, [mode, resetCluster]);

  const nodes = nodesRef.current;
  const leaderCount = countLeaders(nodes);
  const hasLeader = leaderCount === 1;
  const electionAllowed = mode === "election" && canHoldElection(nodes);
  const crashAllowed = mode === "election" && hasLeader;
  const runElectionBusy = sim.current.campaignActive;
  const runElectionUnavailable = mode === "election" && (!electionAllowed || runElectionBusy);
  void uiEpoch;

  return (
    <div className="dt-demo-root le">
      <div className="le-canvas-wrap" ref={wrapRef}>
        <canvas ref={canvasRef} className="le-canvas" aria-label="Three replicas electing a leader" />
      </div>
      <p className="le-status" ref={statusElRef} aria-live="polite" />
      <div className="le-controls" role="group" aria-label="Leader election simulation">
        <div className="le-segment" role="radiogroup" aria-label="Coordination mode">
          <label className={`le-segment-btn ${mode === "chaos" ? "active" : ""}`}>
            <input
              type="radio"
              name="le-mode"
              checked={mode === "chaos"}
              onChange={() => setMode("chaos")}
            />
            <span>Chaos</span>
          </label>
          <label className={`le-segment-btn ${mode === "election" ? "active" : ""}`}>
            <input
              type="radio"
              name="le-mode"
              checked={mode === "election"}
              onChange={() => setMode("election")}
            />
            <span>Election</span>
          </label>
        </div>
        <p className="le-mode-hint">
          {mode === "chaos"
            ? "Replicas can self-promote — split brain risk."
            : "Majority vote (2 of 3) picks one leader."}
        </p>
        <div className="le-actions">
          {mode === "chaos" ? (
            <button type="button" onClick={selfPromoteAll}>
              Self-promote all replicas
            </button>
          ) : (
            <button
              type="button"
              ref={runElectionBtnRef}
              className={runElectionUnavailable ? "le-unavailable" : undefined}
              aria-disabled={runElectionUnavailable || undefined}
              onClick={() => {
                if (runElectionUnavailable) return;
                runElection();
              }}
            >
              Run election
            </button>
          )}
          <button
            type="button"
            className={`secondary${!crashAllowed ? " le-unavailable" : ""}`}
            aria-disabled={!crashAllowed || undefined}
            onClick={() => {
              if (!crashAllowed) return;
              crashLeader();
            }}
          >
            Crash current leader
          </button>
          <button type="button" onClick={clientWrite}>
            Client write
          </button>
          <button type="button" ref={resetClusterBtnRef} onClick={resetCluster} className="secondary">
            Reset cluster
          </button>
        </div>
      </div>
      <style>{`${demoChromeCss}
        .le { display: flex; flex-direction: column; gap: 0.55rem; --demo-accent: #fbbf24; }
        .le-canvas-wrap { order: 1; flex-shrink: 0; width: 100%; height: 348px; border-radius: 18px; border: 2px solid rgba(251,191,36,0.4); box-shadow: 0 24px 64px rgba(15,23,42,0.35); background: #020617; overflow: hidden; }
        .le-status { order: 2; margin: 0; font-size: 0.86rem; line-height: 1.35; color: #cbd5e1; min-height: calc(1 * 1.35em); max-height: calc(1 * 1.35em); overflow: hidden; }
        .le-controls { order: 3; padding: 0.65rem 0.75rem; border-radius: 14px; background: rgba(2,8,18,0.72); border: 1px solid rgba(251,191,36,0.35); display: flex; flex-direction: column; gap: 0.45rem; min-height: 168px; }
        .le-segment { display: flex; width: 100%; border-radius: 10px; overflow: hidden; border: 1px solid rgba(251,191,36,0.45); min-height: 44px; }
        .le-segment-btn { flex: 1; display: flex; align-items: center; justify-content: center; margin: 0; min-height: 44px; font-size: 0.85rem; color: #fde68a; cursor: pointer; background: rgba(15,23,42,0.85); position: relative; border-radius: 0; }
        .le-segment-btn:first-child { border-radius: 9px 0 0 9px; }
        .le-segment-btn:last-child { border-radius: 0 9px 9px 0; }
        .le-segment-btn input { position: absolute; opacity: 0; inset: 0; cursor: pointer; margin: 0; }
        .le-segment-btn:has(input:focus-visible) { outline: 2px solid #fde68a; outline-offset: -2px; z-index: 1; }
        .le-segment-btn.active { background: rgba(251,191,36,0.22); font-weight: 600; }
        .le-mode-hint { margin: 0; font-size: 0.78rem; color: #94a3b8; line-height: 1.3; }
        .le-actions { display: flex; flex-wrap: wrap; gap: 0.45rem; min-height: calc(44px * 2 + 0.45rem); align-content: flex-start; }
        .le-actions button { flex: 1 1 calc(50% - 0.45rem); min-height: 44px; padding: 0.5rem 0.55rem; border-radius: 10px; border: 1px solid rgba(251,191,36,0.45); background: rgba(15,23,42,0.85); color: #fffbeb; font-size: 0.85rem; cursor: pointer; }
        .le-actions button.secondary { border-color: rgba(148,163,184,0.35); color: #cbd5e1; }
        .le-actions button.le-unavailable,
        .le-actions button[aria-disabled="true"] { opacity: 0.42; cursor: default; }
        .le-canvas { display: block; width: 100%; height: 100%; touch-action: manipulation; box-sizing: border-box; }
        @media (max-width: 559px) {
          .le { gap: 0.35rem; }
          .le-canvas-wrap { height: 236px; }
          .le-status { font-size: 0.75rem; min-height: calc(2 * 1.35em); max-height: calc(2 * 1.35em); }
          @media (max-width: 389px) {
            .le-status { min-height: calc(3 * 1.35em); max-height: calc(3 * 1.35em); }
          }
          .le-controls { padding: 0.45rem 0.5rem; gap: 0.3rem; min-height: 148px; }
          .le-mode-hint { display: none; }
          .le-segment-btn { min-height: 44px; font-size: 0.78rem; }
          .le-actions { min-height: calc(44px * 2 + 0.3rem); gap: 0.3rem; }
          .le-actions button { flex: 1 1 calc(50% - 0.3rem); min-height: 44px; font-size: 0.75rem; padding: 0.3rem 0.35rem; line-height: 1.15; }
        }
      `}</style>
    </div>
  );
}