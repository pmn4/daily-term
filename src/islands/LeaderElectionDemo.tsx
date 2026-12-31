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

const SLUG = "leader-election";
type NodeId = "A" | "B" | "C";
const NODES: NodeId[] = ["A", "B", "C"];
export type LeMode = "chaos" | "election";

export type NodeState = {
  id: NodeId;
  alive: boolean;
  isLeader: boolean;
};

/** Deterministic toy election: highest alive id wins a majority vote. */
export function pickElectionWinner(nodes: NodeState[]): NodeId | null {
  const alive = nodes.filter((n) => n.alive);
  if (!alive.length) return null;
  const sorted = [...alive].sort((a, b) => b.id.localeCompare(a.id));
  return sorted[0].id;
}

export function countLeaders(nodes: NodeState[]) {
  return nodes.filter((n) => n.alive && n.isLeader).length;
}

export function lastActionClause(
  kind: "split" | "ok-write" | "elected" | "chaos" | "crash" | "failover" | null,
  detail: string
) {
  if (!kind) return null;
  if (kind === "split") return `Last: ${detail} — split brain on the write path`;
  if (kind === "ok-write") return `Last: write committed through leader ${detail}`;
  if (kind === "elected") return `Last: term ${detail} — one coordinator elected`;
  if (kind === "chaos") return `Last: ${detail} declared itself leader without a vote`;
  if (kind === "crash") return `Last: leader ${detail} stopped heartbeating`;
  if (kind === "failover") return `Last: failover — ${detail} became leader`;
  return null;
}

/** Status mirrors counters; reserve three lines at narrow widths. */
export function deriveLeStatus(
  mode: LeMode,
  term: number,
  nodes: NodeState[],
  okWrites: number,
  conflicts: number,
  inFlight: number,
  lastClause: string | null
) {
  const leaders = countLeaders(nodes);
  const modeLabel = mode === "chaos" ? "Chaos (no election)" : "Leader election";
  const counters = `Leaders ${leaders} · Term ${term} · OK ${okWrites} · Conflicts ${conflicts}`;
  if (inFlight > 0) {
    return `${modeLabel} · ${counters} · Ballots in flight`;
  }
  if (lastClause) return `${modeLabel} · ${counters} — ${lastClause}`;
  if (mode === "chaos") {
    return `${modeLabel} · ${counters} — Self-promote replicas or issue a write.`;
  }
  return `${modeLabel} · ${counters} — Run an election, then route writes to the leader.`;
}

function poseFor(node: NodeState, campaigning: boolean): string {
  if (!node.alive) return "server-defeated.webp";
  if (campaigning && !node.isLeader) return "server-campaign.webp";
  if (node.isLeader) return "server-leader.webp";
  return "server-idle.webp";
}

function drawBackdrop(ctx: CanvasRenderingContext2D, pack: ArtPack, ww: number, hh: number) {
  const bg = assetByFile(pack, "bg-1-floor.webp");
  if (!bg) return;
  const scale = Math.max(ww / bg.img.width, hh / bg.img.height) * 1.03;
  const dw = bg.img.width * scale;
  const dh = bg.img.height * scale;
  ctx.drawImage(bg.img, (ww - dw) / 2, hh - dh, dw, dh);
}

type NodeLayout = { id: NodeId; x: number; floorY: number; scale: number };

function layoutNodes(pack: ArtPack, ww: number, hh: number): { nodes: NodeLayout[]; bounds: SpriteBounds | null } {
  const idle = assetByFile(pack, "server-idle.webp");
  if (!idle) return { nodes: [], bounds: null };
  const xs = [ww * 0.2, ww * 0.5, ww * 0.8];
  let scale = Math.min((hh * 0.4) / idle.img.height, (ww * 0.22) / idle.img.width);
  let floorY = hh * 0.86;
  const pad = 8;
  for (let attempt = 0; attempt < 14; attempt++) {
    const layouts = NODES.map((id, i) => ({ id, x: xs[i], floorY, scale }));
    const boxes = layouts.map((n) => spriteBounds(idle.img, idle.meta, n.x, n.floorY, n.scale));
    const u = boxes.reduce((acc, b) => unionBounds(acc, b));
    if (u.top >= pad && u.bottom <= hh - pad && u.right - u.left <= ww - pad * 2) {
      return { nodes: layouts, bounds: u };
    }
    scale *= 0.93;
    floorY = hh * 0.84;
  }
  return {
    nodes: NODES.map((id, i) => ({ id, x: xs[i], floorY: hh * 0.84, scale: scale * 0.88 })),
    bounds: null,
  };
}

function drawSplitFx(
  ctx: CanvasRenderingContext2D,
  pack: ArtPack,
  x: number,
  y: number,
  strength: number,
  scale: number
) {
  const fx = assetByFile(pack, "fx-split.webp");
  if (!fx || strength <= 0.05) return;
  ctx.save();
  ctx.globalAlpha = Math.min(1, strength);
  drawSprite(ctx, fx.img, fx.meta, x, y, scale * 0.22);
  ctx.restore();
}

export default function LeaderElectionDemo() {
  const reduced = useReducedMotion() ?? false;
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const packRef = useRef<ArtPack | null>(null);
  const statusElRef = useRef<HTMLParagraphElement>(null);
  const [mode, setMode] = useState<LeMode>("chaos");
  const [artReady, setArtReady] = useState(false);
  const termRef = useRef(1);
  const nodesRef = useRef<NodeState[]>(NODES.map((id) => ({ id, alive: true, isLeader: false })));
  const okRef = useRef(0);
  const conflictsRef = useRef(0);
  const lastClauseRef = useRef<string | null>(null);
  const sim = useRef({ campaignT: 0, campaignActive: false, splitPulse: 0, pulse: 0 });

  useEffect(() => {
    loadArtPack(SLUG).then((pack) => {
      packRef.current = pack;
      setArtReady(pack.ready);
    });
  }, []);

  const syncStatus = useCallback((inFlight: number) => {
    const text = deriveLeStatus(
      mode,
      termRef.current,
      nodesRef.current,
      okRef.current,
      conflictsRef.current,
      inFlight,
      lastClauseRef.current
    );
    if (statusElRef.current) statusElRef.current.textContent = text;
  }, [mode]);

  const publishCanvas = useCallback(
    (canvas: HTMLCanvasElement, inFlight: number) => {
      const leaders = countLeaders(nodesRef.current);
      canvas.dataset.dtLeMode = mode === "chaos" ? "chaos" : "election";
      canvas.dataset.dtLeLeaders = String(leaders);
      canvas.dataset.dtLeTerm = String(termRef.current);
      canvas.dataset.dtLeOk = String(okRef.current);
      canvas.dataset.dtLeConflicts = String(conflictsRef.current);
      canvas.dataset.dtLeInFlight = String(inFlight);
      canvas.dataset.dtLeStatus = deriveLeStatus(
        mode,
        termRef.current,
        nodesRef.current,
        okRef.current,
        conflictsRef.current,
        inFlight,
        lastClauseRef.current
      );
    },
    [mode]
  );

  const bump = useCallback(() => {
    syncStatus(sim.current.campaignActive ? 1 : 0);
  }, [syncStatus]);

  const paint = useCallback(() => {
    const canvas = canvasRef.current;
    const pack = packRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const ww = canvas.clientWidth;
    const hh = canvas.clientHeight;
    const dpr = getCanvasDpr();
    if (canvas.width !== Math.round(ww * dpr) || canvas.height !== Math.round(hh * dpr)) {
      canvas.width = Math.round(ww * dpr);
      canvas.height = Math.round(hh * dpr);
      canvas.style.width = `${ww}px`;
      canvas.style.height = `${hh}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
    ctx.clearRect(0, 0, ww, hh);

    if (!pack?.ready) {
      ctx.fillStyle = "#0f172a";
      ctx.fillRect(0, 0, ww, hh);
      reportStageCharacterMetrics(canvas, null, ww, hh);
      publishCanvas(canvas, 0);
      return;
    }

    drawBackdrop(ctx, pack, ww, hh);
    const layout = layoutNodes(pack, ww, hh);
    const leaders = countLeaders(nodesRef.current);
    let union: SpriteBounds | null = null;

    for (const n of layout.nodes) {
      const state = nodesRef.current.find((s) => s.id === n.id)!;
      const campaigning = sim.current.campaignActive && state.alive && !state.isLeader;
      const file = poseFor(state, campaigning);
      const asset = assetByFile(pack, file);
      if (!asset) continue;
      drawSprite(ctx, asset.img, asset.meta, n.x, n.floorY, n.scale);
      const b = spriteBounds(asset.img, asset.meta, n.x, n.floorY, n.scale);
      union = union ? unionBounds(union, b) : b;
      if (state.isLeader && state.alive) {
        const crown = assetByFile(pack, "fx-crown.webp");
        if (crown) {
          drawSprite(ctx, crown.img, crown.meta, n.x, b.top + 8, n.scale * 0.35);
        }
      }
    }

    if (leaders > 1) {
      sim.current.splitPulse = reduced ? 1 : 0.72 + Math.sin(sim.current.pulse * 2) * 0.2;
      drawSplitFx(ctx, pack, ww / 2, hh * 0.35, sim.current.splitPulse, layout.nodes[0]?.scale ?? 1);
    } else if (sim.current.splitPulse > 0) {
      sim.current.splitPulse *= 0.88;
    }

    reportStageCharacterMetrics(canvas, union, ww, hh);
    const inFlight = sim.current.campaignActive ? 1 : 0;
    publishCanvas(canvas, inFlight);
    syncStatus(inFlight);
  }, [publishCanvas, reduced, syncStatus]);

  const finishElection = useCallback(() => {
    const winner = pickElectionWinner(nodesRef.current);
    nodesRef.current = nodesRef.current.map((n) => ({
      ...n,
      isLeader: n.alive && n.id === winner,
    }));
    sim.current.campaignActive = false;
    sim.current.campaignT = 0;
    const w = winner ?? "none";
    lastClauseRef.current = lastActionClause(
      okRef.current > 0 && termRef.current > 1 ? "failover" : "elected",
      okRef.current > 0 && termRef.current > 1 ? `${w} after crash` : String(termRef.current)
    );
    bump();
    paint();
  }, [bump, paint]);

  const runElection = useCallback(() => {
    if (mode !== "election") return;
    termRef.current += 1;
    nodesRef.current = nodesRef.current.map((n) => ({ ...n, isLeader: false }));
    sim.current.campaignActive = true;
    sim.current.campaignT = reduced ? 4 : 36;
    lastClauseRef.current = null;
    bump();
    paint();
  }, [mode, reduced, bump, paint]);

  const selfPromoteAll = useCallback(() => {
    if (mode !== "chaos") return;
    nodesRef.current = nodesRef.current.map((n) => ({
      ...n,
      isLeader: n.alive,
    }));
    lastClauseRef.current = lastActionClause("chaos", "Every live replica");
    bump();
    paint();
  }, [mode, bump, paint]);

  const clientWrite = useCallback(() => {
    const leaders = nodesRef.current.filter((n) => n.alive && n.isLeader);
    if (!leaders.length) {
      lastClauseRef.current = "Last: write rejected — no leader to serialize mutations";
      bump();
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
    bump();
    paint();
  }, [bump, paint]);

  const crashLeader = useCallback(() => {
    const leader = nodesRef.current.find((n) => n.alive && n.isLeader);
    if (!leader) return;
    const id = leader.id;
    nodesRef.current = nodesRef.current.map((n) =>
      n.id === id ? { ...n, alive: false, isLeader: false } : n
    );
    lastClauseRef.current = lastActionClause("crash", id);
    bump();
    paint();
  }, [bump, paint]);

  const resetCluster = useCallback(() => {
    termRef.current = 1;
    okRef.current = 0;
    conflictsRef.current = 0;
    lastClauseRef.current = null;
    nodesRef.current = NODES.map((id) => ({ id, alive: true, isLeader: false }));
    sim.current = { campaignT: 0, campaignActive: false, splitPulse: 0, pulse: 0 };
    bump();
    paint();
  }, [bump, paint]);

  useEffect(() => {
    if (!artReady) return;
    let raf = 0;
    const tick = () => {
      sim.current.pulse += reduced ? 0 : 0.018;
      if (sim.current.campaignActive && sim.current.campaignT > 0) {
        sim.current.campaignT -= 1;
        if (sim.current.campaignT === 0) finishElection();
      }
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
  }, [artReady, paint, reduced, finishElection]);

  useEffect(() => {
    resetCluster();
  }, [mode, resetCluster]);

  return (
    <div className="dt-demo-root le">
      <div className="le-controls" role="group" aria-label="Leader election simulation">
        <fieldset className="le-modes">
          <legend className="le-legend">Coordination mode</legend>
          <label className="le-radio">
            <input
              type="radio"
              name="le-mode"
              checked={mode === "chaos"}
              onChange={() => setMode("chaos")}
            />
            Chaos — no election (split brain risk)
          </label>
          <label className="le-radio">
            <input
              type="radio"
              name="le-mode"
              checked={mode === "election"}
              onChange={() => setMode("election")}
            />
            Leader election — one coordinator
          </label>
        </fieldset>
        <div className="le-actions">
          {mode === "chaos" ? (
            <button type="button" onClick={selfPromoteAll}>
              Self-promote all replicas
            </button>
          ) : (
            <button type="button" onClick={runElection}>
              Run election
            </button>
          )}
          <button
            type="button"
            onClick={crashLeader}
            className="secondary"
            disabled={mode === "chaos"}
            aria-disabled={mode === "chaos"}
          >
            Crash current leader
          </button>
          <button type="button" onClick={clientWrite}>
            Client write
          </button>
          <button type="button" onClick={resetCluster} className="secondary">
            Reset cluster
          </button>
        </div>
      </div>
      <p className="le-status" ref={statusElRef} aria-live="polite" />
      <canvas ref={canvasRef} className="le-canvas" aria-label="Three replicas electing a leader" />
      <style>{`${demoChromeCss}
        .le { display: flex; flex-direction: column; gap: 0.55rem; --demo-accent: #fbbf24; }
        .le-controls { padding: 0.65rem 0.75rem; border-radius: 14px; background: rgba(2,8,18,0.72); border: 1px solid rgba(251,191,36,0.35); display: flex; flex-direction: column; gap: 0.5rem; }
        .le-modes { border: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 0.35rem; }
        .le-legend { font-size: 0.78rem; color: #94a3b8; padding: 0; margin-bottom: 0.15rem; }
        .le-radio { display: flex; gap: 0.45rem; align-items: flex-start; font-size: 0.85rem; color: #fde68a; cursor: pointer; }
        .le-radio input { margin-top: 0.2rem; }
        .le-actions { display: flex; flex-wrap: wrap; gap: 0.45rem; min-height: calc(44px * 2 + 0.45rem); align-content: flex-start; }
        .le-actions button { flex: 1 1 calc(50% - 0.45rem); min-height: 44px; padding: 0.5rem 0.55rem; border-radius: 10px; border: 1px solid rgba(251,191,36,0.45); background: rgba(15,23,42,0.85); color: #fffbeb; font-size: 0.85rem; cursor: pointer; }
        .le-actions button.secondary { border-color: rgba(148,163,184,0.35); color: #cbd5e1; }
        .le-actions button:disabled { opacity: 0.42; cursor: not-allowed; }
        .le-status { margin: 0; font-size: 0.86rem; line-height: 1.35; color: #cbd5e1; height: calc(3 * 1.35em); overflow: hidden; }
        .le-canvas { width: 100%; max-width: 100%; height: min(46vw, 380px); min-height: 260px; border-radius: 18px; border: 2px solid rgba(251,191,36,0.4); box-shadow: 0 24px 64px rgba(15,23,42,0.35); background: #020617; touch-action: manipulation; }
        @media (max-width: 559px) {
          .le-controls { padding: 0.5rem 0.55rem; gap: 0.35rem; }
          .le-radio { font-size: 0.74rem; }
          .le-legend { font-size: 0.72rem; }
          .le-actions { min-height: calc(52px * 2 + 0.35rem); }
          .le-actions button { flex: 1 1 calc(50% - 0.35rem); min-height: 52px; font-size: 0.72rem; padding: 0.35rem 0.4rem; line-height: 1.2; }
          .le-status { font-size: 0.74rem; height: calc(3 * 1.35em); }
          .le-canvas { height: min(42vw, 200px); min-height: 168px; }
        }
      `}</style>
    </div>
  );
}