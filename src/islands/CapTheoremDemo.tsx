import { useCallback, useEffect, useRef, useState } from "react";
import gsap from "gsap";
import { useReducedMotion } from "motion/react";
import { demoChromeCss } from "./demo-chrome";
import { isOgCaptureMode, markOgReady } from "../lib/og-capture";
import {
  assetByFile,
  drawArtSkeleton,
  drawSprite,
  loadArtPack,
  reportStageCharacterMetrics,
  spriteBounds,
  unionBounds,
  type ArtPack,
  type SpriteBounds,
} from "./art-pack";

const SLUG = "cap-theorem";
const ogCapture = isOgCaptureMode();
const HUD_HEIGHT = 54;
const HUD_MARGIN = 10;
/** Pill + warning triangle stack above replica heads (px). */
const CONFLICT_CHROME_H = 50;
const CANVAS_EDGE_PAD = 6;

type CapMode = "cp" | "ap";

type ReplicaState = { label: string; version: number };

function replicasDiverged(a: ReplicaState, b: ReplicaState) {
  return a.version !== b.version || a.label !== b.label;
}

type InkBounds = { left: number; top: number; right: number; bottom: number };

const PILL_H = 20;
const PILL_PAD_X = 8;

function drawLabelPill(
  ctx: CanvasRenderingContext2D,
  x: number,
  baselineY: number,
  text: string,
  fg: string
): InkBounds {
  ctx.font = "bold 12px ui-monospace, monospace";
  const textW = ctx.measureText(text).width;
  const left = x - textW / 2 - PILL_PAD_X;
  const top = baselineY - PILL_H;
  ctx.fillStyle = "rgba(6,12,20,0.92)";
  ctx.beginPath();
  ctx.roundRect(left, top, textW + PILL_PAD_X * 2, PILL_H, 6);
  ctx.fill();
  ctx.strokeStyle = "rgba(45,212,191,0.4)";
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.fillStyle = fg;
  ctx.textAlign = "center";
  ctx.fillText(text, x, baselineY - 6);
  return { left, top, right: left + textW + PILL_PAD_X * 2, bottom: baselineY };
}

function unionInk(a: InkBounds, b: InkBounds): InkBounds {
  return {
    left: Math.min(a.left, b.left),
    top: Math.min(a.top, b.top),
    right: Math.max(a.right, b.right),
    bottom: Math.max(a.bottom, b.bottom),
  };
}

function drawBackdrop(ctx: CanvasRenderingContext2D, pack: ArtPack, ww: number, hh: number) {
  const bg = assetByFile(pack, "bg-1-datacenter.webp");
  if (!bg) return;
  const scale = Math.max(ww / bg.img.width, hh / bg.img.height) * 1.02;
  const dw = bg.img.width * scale;
  const dh = bg.img.height * scale;
  ctx.drawImage(bg.img, (ww - dw) / 2, hh - dh, dw, dh);
}

function drawSyncBeam(
  ctx: CanvasRenderingContext2D,
  x1: number,
  x2: number,
  y: number,
  strength: number,
  reduced: boolean
) {
  if (strength <= 0.04) return;
  const mid = (x1 + x2) / 2;
  ctx.save();
  ctx.globalAlpha = Math.min(0.9, strength);
  const grad = ctx.createLinearGradient(x1, y, x2, y);
  grad.addColorStop(0, "rgba(45,212,191,0.1)");
  grad.addColorStop(0.5, "rgba(52,211,153,0.85)");
  grad.addColorStop(1, "rgba(45,212,191,0.1)");
  ctx.strokeStyle = grad;
  ctx.lineWidth = 3 + strength * 4;
  ctx.beginPath();
  ctx.moveTo(x1, y);
  ctx.lineTo(x2, y);
  ctx.stroke();
  if (!reduced) {
    const t = Date.now() / 280;
    for (let i = -1; i <= 1; i++) {
      const px = mid + Math.sin(t + i) * 18;
      ctx.fillStyle = "rgba(167,243,208,0.9)";
      ctx.beginPath();
      ctx.arc(px, y + Math.cos(t * 1.3 + i) * 3, 3 + strength * 2, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.restore();
}

function drawConflictGlyphs(
  ctx: CanvasRenderingContext2D,
  leftX: number,
  rightX: number,
  headY: number,
  canvasH: number,
  strength: number,
  nodeA: ReplicaState,
  nodeB: ReplicaState
): InkBounds | null {
  if (strength <= 0.05) return null;
  const triStack = 34;
  let labelBaseline = headY - 10;
  let triApexY = labelBaseline - triStack;
  const minTop = CANVAS_EDGE_PAD;
  if (triApexY < minTop) {
    labelBaseline = minTop + triStack;
    triApexY = minTop;
  }
  const maxBaseline = canvasH - HUD_HEIGHT - 12;
  if (labelBaseline > maxBaseline) {
    labelBaseline = maxBaseline;
    triApexY = Math.max(minTop, labelBaseline - triStack);
  }

  ctx.save();
  ctx.globalAlpha = Math.min(1, strength);
  const lPill = drawLabelPill(ctx, leftX, labelBaseline, `v${nodeA.version} · ${nodeA.label}`, "#fda4af");
  const rPill = drawLabelPill(ctx, rightX, labelBaseline, `v${nodeB.version} · ${nodeB.label}`, "#7dd3fc");
  const midX = (leftX + rightX) / 2;
  const triBaseY = labelBaseline - PILL_H - 8;
  ctx.strokeStyle = "#fb923c";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(midX, triApexY);
  ctx.lineTo(midX + 12, triBaseY + 4);
  ctx.lineTo(midX - 12, triBaseY + 4);
  ctx.closePath();
  ctx.stroke();
  ctx.restore();

  const triBounds: InkBounds = {
    left: midX - 12,
    top: triApexY,
    right: midX + 12,
    bottom: triBaseY + 4,
  };
  return unionInk(unionInk(lPill, rPill), triBounds);
}

/** Narrow center-only partition — keeps robot sprites visible on both sides. */
function drawPartitionWall(
  ctx: CanvasRenderingContext2D,
  centerX: number,
  topY: number,
  bottomY: number,
  pulse: number,
  phase: number,
  reduced: boolean
) {
  const gapW = 14 + pulse * 6;
  ctx.save();
  const grad = ctx.createLinearGradient(centerX - gapW, 0, centerX + gapW, 0);
  grad.addColorStop(0, "rgba(251,146,60,0)");
  grad.addColorStop(0.35, "rgba(251,191,36,0.85)");
  grad.addColorStop(0.5, "rgba(254,243,199,0.95)");
  grad.addColorStop(0.65, "rgba(251,191,36,0.85)");
  grad.addColorStop(1, "rgba(251,146,60,0)");
  ctx.fillStyle = grad;
  ctx.fillRect(centerX - gapW, topY, gapW * 2, bottomY - topY);

  ctx.strokeStyle = `rgba(45,212,191,${0.45 + pulse * 0.35})`;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(centerX, topY);
  ctx.lineTo(centerX, bottomY);
  ctx.stroke();

  if (!reduced) {
    for (let i = 0; i < 5; i++) {
      const t = topY + ((bottomY - topY) * (i + 1)) / 6;
      const j = Math.sin(phase * 3 + i) * 5;
      ctx.strokeStyle = "rgba(253,224,71,0.7)";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(centerX - 4 + j, t - 8);
      ctx.lineTo(centerX + 4 + j, t + 8);
      ctx.stroke();
    }
  }
  ctx.restore();
}

function drawClient(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  pulse: number
) {
  ctx.save();
  ctx.translate(x, y);
  const s = 1 + pulse * 0.06;
  ctx.scale(s, s);
  ctx.fillStyle = "#1e293b";
  ctx.strokeStyle = "#2dd4bf";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(-22, -16, 44, 30, 4);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = "#0f766e";
  ctx.fillRect(-18, -12, 36, 22);
  ctx.fillStyle = "#99f6e4";
  ctx.fillRect(6, 14, 18, 4);
  ctx.restore();
}

function layoutNodes(pack: ArtPack, ww: number, hh: number, reserveTop = 0) {
  const idle = assetByFile(pack, "replica-idle.webp");
  const marginX = ww * 0.08;
  const floorY = hh - HUD_HEIGHT - HUD_MARGIN;
  const leftX = ww * 0.28;
  const rightX = ww * 0.72;
  const centerX = ww * 0.5;
  const hudTop = hh - HUD_HEIGHT;
  const topLimit = reserveTop + CANVAS_EDGE_PAD;
  if (!idle) return { scale: 0.45, floorY, leftX, rightX, centerX, hudTop };

  let scale = ((hh - HUD_HEIGHT - HUD_MARGIN - reserveTop - hh * 0.08) * 0.52) / idle.img.height;
  for (let i = 0; i < 8; i++) {
    const l = spriteBounds(idle.img, idle.meta, leftX, floorY, scale);
    const r = spriteBounds(idle.img, idle.meta, rightX, floorY, scale, { flipX: true });
    const u = unionBounds(l, r);
    const wNeed = u.right - u.left;
    const hNeed = u.bottom - u.top;
    const vertRoom = hh - HUD_HEIGHT - HUD_MARGIN - reserveTop;
    scale = Math.min(
      ((ww - marginX * 2) / wNeed) * scale,
      (vertRoom / hNeed) * scale,
      0.72
    );
    if (u.top < topLimit) {
      scale *= 0.94;
    }
  }
  return { scale, floorY, leftX, rightX, centerX, hudTop };
}

function poseFor(partition: boolean, diverged: boolean, pending: boolean): { left: string; right: string } {
  if (!partition) return { left: "replica-idle.webp", right: "replica-idle.webp" };
  if (diverged) return { left: "replica-split.webp", right: "replica-split.webp" };
  if (pending) return { left: "replica-wait.webp", right: "replica-wait.webp" };
  // Partitioned but still one logical snapshot — avoid idle checkmark halo art.
  return { left: "replica-wait.webp", right: "replica-wait.webp" };
}

function reportCapDemoMetrics(
  canvas: HTMLCanvasElement,
  nodeA: ReplicaState,
  nodeB: ReplicaState,
  stageUnion: SpriteBounds | null,
  hudTop: number,
  poseFile: string,
  partitionOn: boolean
) {
  canvas.dataset.dtCapNodeA = nodeA.label;
  canvas.dataset.dtCapNodeB = nodeB.label;
  canvas.dataset.dtCapVerA = String(nodeA.version);
  canvas.dataset.dtCapVerB = String(nodeB.version);
  canvas.dataset.dtCapDiverged = replicasDiverged(nodeA, nodeB) ? "1" : "0";
  canvas.dataset.dtCapPose = poseFile.replace("replica-", "").replace(".webp", "");
  canvas.dataset.dtCapPartition = partitionOn ? "1" : "0";
  if (stageUnion) {
    const overlap = stageUnion.bottom > hudTop - 2;
    canvas.dataset.dtCapHudOverlap = overlap ? "1" : "0";
  } else {
    delete canvas.dataset.dtCapHudOverlap;
  }
}

function MotionButtons({
  attemptWrite,
  resetCluster,
}: {
  attemptWrite: () => void;
  resetCluster: () => void;
}) {
  return (
    <div className="cap-actions">
      <button type="button" onClick={attemptWrite}>
        Write update
      </button>
      <button type="button" className="secondary" onClick={resetCluster}>
        Reset replicas
      </button>
    </div>
  );
}

export default function CapTheoremDemo() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const packRef = useRef<ArtPack | null>(null);
  const [artReady, setArtReady] = useState(false);
  const [partition, setPartition] = useState(false);
  const [mode, setMode] = useState<CapMode>("cp");
  const [status, setStatus] = useState("Replicas agree — reads are consistent.");
  const reduced = useReducedMotion();

  const sim = useRef({
    nodeA: { label: "berry", version: 1 } as ReplicaState,
    nodeB: { label: "berry", version: 1 } as ReplicaState,
    partitionPulse: 0,
    syncBeam: 1,
    conflict: 0,
    writeFlash: 0,
    pendingWrite: false,
    phase: 0,
  });

  useEffect(() => {
    loadArtPack(SLUG).then((p) => {
      packRef.current = p;
      setArtReady(true);
    });
  }, []);

  useEffect(() => {
    if (!ogCapture || !artReady) return;
    setPartition(true);
    setMode("ap");
    const s = sim.current;
    s.nodeA = { label: "citrus", version: 2 };
    s.nodeB = { label: "berry", version: 1 };
    s.conflict = 1;
    s.partitionPulse = 1;
    s.syncBeam = 0;
    s.pendingWrite = false;
    setStatus("AP: both sides accepted traffic — available, but versions disagree.");
  }, [artReady]);

  const syncSimToManifest = useCallback(() => {
    const s = sim.current;
    s.nodeA = { label: "berry", version: 1 };
    s.nodeB = { label: "berry", version: 1 };
    s.syncBeam = 1;
    s.conflict = 0;
    s.pendingWrite = false;
    s.writeFlash = 0;
  }, []);

  useEffect(() => {
    if (ogCapture) return;
    syncSimToManifest();
    setStatus(partition ? "Partition up — pick CP or AP, then try a write." : "Replicas agree — reads are consistent.");
  }, [partition, mode, syncSimToManifest]);

  const resetCluster = useCallback(() => {
    setPartition(false);
    setMode("cp");
    syncSimToManifest();
    sim.current.partitionPulse = 0;
    setStatus("Replicas agree — reads are consistent.");
  }, [syncSimToManifest]);

  const attemptWrite = () => {
    const s = sim.current;
    const next = s.nodeA.label === "berry" ? "citrus" : "berry";
    s.writeFlash = 1;
    gsap.fromTo(wrapRef.current, { scale: 1 }, { scale: 1.015, duration: 0.08, yoyo: true, repeat: 1 });

    if (!partition) {
      s.nodeA = { label: next, version: s.nodeA.version + 1 };
      s.nodeB = { label: next, version: s.nodeB.version + 1 };
      s.syncBeam = 1;
      s.conflict = 0;
      s.pendingWrite = false;
      setStatus(`Write replicated — both nodes now hold “${next}”.`);
      return;
    }

    if (mode === "cp") {
      s.pendingWrite = true;
      s.syncBeam = 0.15;
      s.conflict = 0;
      setStatus("CP: write blocked while partitioned — consistency preserved, availability lost.");
      return;
    }

    s.nodeA = { label: next, version: s.nodeA.version + 1 };
    s.nodeB = { label: s.nodeB.label, version: s.nodeB.version };
    s.syncBeam = 0;
    s.pendingWrite = false;
    const diverged = replicasDiverged(s.nodeA, s.nodeB);
    s.conflict = diverged ? 1 : 0;
    if (!diverged) {
      setStatus("AP: write accepted locally — replication cannot cross the partition yet.");
      return;
    }
    if (s.nodeA.label === s.nodeB.label) {
      setStatus("AP: same value, different revisions — replicas are not logically consistent.");
    } else {
      setStatus("AP: both sides accepted traffic — available, but versions disagree.");
    }
  };

  const paint = useCallback(() => {
    const c = canvasRef.current;
    const pack = packRef.current;
    if (!c) return;
    const ctx = c.getContext("2d");
    if (!ctx) return;
    const w = c.clientWidth;
    const h = c.clientHeight;
    const s = sim.current;
    ctx.clearRect(0, 0, w, h);

    if (!pack?.ready) {
      drawArtSkeleton(ctx, w, h, "#2dd4bf");
      reportStageCharacterMetrics(c, null, w, h);
      return;
    }

    drawBackdrop(ctx, pack, w, h);
    const diverged = replicasDiverged(s.nodeA, s.nodeB);
    const showConflict = diverged && partition && mode === "ap";
    const layout = layoutNodes(pack, w, h, showConflict ? CONFLICT_CHROME_H : 0);
    const poses = poseFor(partition, diverged, s.pendingWrite);

    const leftAsset = assetByFile(pack, poses.left);
    const rightAsset = assetByFile(pack, poses.right);
    let stageUnion: SpriteBounds | null = null;
    let leftBounds: SpriteBounds | null = null;
    let rightBounds: SpriteBounds | null = null;

    if (leftAsset) {
      drawSprite(ctx, leftAsset.img, leftAsset.meta, layout.leftX, layout.floorY, layout.scale);
      leftBounds = spriteBounds(leftAsset.img, leftAsset.meta, layout.leftX, layout.floorY, layout.scale);
      stageUnion = leftBounds;
    }
    if (rightAsset) {
      drawSprite(ctx, rightAsset.img, rightAsset.meta, layout.rightX, layout.floorY, layout.scale, { flipX: true });
      rightBounds = spriteBounds(rightAsset.img, rightAsset.meta, layout.rightX, layout.floorY, layout.scale, {
        flipX: true,
      });
      stageUnion = stageUnion ? unionBounds(stageUnion, rightBounds) : rightBounds;
    }

    const beamY = layout.floorY - (h - layout.hudTop) * 0.55;
    if (!partition) {
      drawSyncBeam(ctx, layout.leftX + 40, layout.rightX - 40, beamY, s.syncBeam, !!reduced);
    }

    if (partition && s.partitionPulse > 0.05) {
      const topY = layout.floorY - (layout.floorY - h * 0.1) * 0.85;
      drawPartitionWall(
        ctx,
        layout.centerX,
        topY,
        layout.floorY - 6,
        s.partitionPulse,
        s.phase,
        !!reduced
      );
    }

    let conflictInk: InkBounds | null = null;
    if (showConflict) {
      const headY = Math.min(leftBounds?.top ?? layout.floorY, rightBounds?.top ?? layout.floorY);
      conflictInk = drawConflictGlyphs(
        ctx,
        layout.leftX,
        layout.rightX,
        headY,
        h,
        s.conflict,
        s.nodeA,
        s.nodeB
      );
    }

    drawClient(ctx, w * 0.08, layout.floorY - (h - layout.hudTop) * 0.35, s.writeFlash);

    const hudY = layout.hudTop;
    ctx.save();
    ctx.fillStyle = "rgba(6,12,20,0.72)";
    ctx.fillRect(12, hudY, w - 24, HUD_HEIGHT);
    ctx.strokeStyle = "rgba(45,212,191,0.35)";
    ctx.strokeRect(12, hudY, w - 24, HUD_HEIGHT);
    ctx.fillStyle = "#e2e8f0";
    ctx.font = "600 12px ui-monospace, monospace";
    ctx.fillText(`Node A: ${s.nodeA.label} @v${s.nodeA.version}`, 22, hudY + 22);
    ctx.fillText(`Node B: ${s.nodeB.label} @v${s.nodeB.version}`, 22, hudY + 40);
    if (partition) {
      ctx.fillStyle = mode === "cp" ? "#6ee7b7" : "#fcd34d";
      ctx.textAlign = "right";
      ctx.fillText(mode === "cp" ? "CP · consistency" : "AP · availability", w - 22, hudY + 32);
      ctx.textAlign = "left";
    }
    ctx.restore();

    reportStageCharacterMetrics(c, stageUnion, w, h);
    reportCapDemoMetrics(c, s.nodeA, s.nodeB, stageUnion, layout.hudTop, poses.left, partition);
    if (conflictInk) {
      const inBounds =
        conflictInk.top >= CANVAS_EDGE_PAD &&
        conflictInk.left >= CANVAS_EDGE_PAD &&
        conflictInk.right <= w - CANVAS_EDGE_PAD &&
        conflictInk.bottom <= h - CANVAS_EDGE_PAD;
      c.dataset.dtCapConflictInBounds = inBounds ? "1" : "0";
    } else {
      delete c.dataset.dtCapConflictInBounds;
    }
    if (ogCapture && pack?.ready && showConflict && conflictInk) markOgReady(c);
  }, [mode, partition, reduced]);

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
      s.phase += reduced ? 0 : 0.012;
      if (partition) {
        s.partitionPulse = Math.min(1, s.partitionPulse + (reduced ? 1 : 0.04));
      } else {
        s.partitionPulse *= 0.88;
        if (s.partitionPulse < 0.02) s.partitionPulse = 0;
        s.pendingWrite = false;
      }
      if (s.writeFlash > 0) s.writeFlash *= 0.9;
      if (!partition && s.syncBeam < 1) s.syncBeam = Math.min(1, s.syncBeam + 0.05);
      const diverged = replicasDiverged(s.nodeA, s.nodeB);
      if (partition && mode === "ap" && diverged) {
        if (!reduced) s.conflict = 0.82 + Math.sin(s.phase * 2) * 0.12;
        else if (s.conflict < 0.8) s.conflict = 1;
      } else if (s.conflict > 0) {
        s.conflict *= 0.85;
        if (s.conflict < 0.05) s.conflict = 0;
      }
      paint();
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
    };
  }, [paint, partition, mode, reduced, artReady]);

  return (
    <div className="dt-demo-root cap" ref={wrapRef}>
      <div className="cap-controls" role="group" aria-label="CAP theorem simulation controls">
        <label className="dt-toggle">
          <input
            type="checkbox"
            checked={partition}
            onChange={(e) => setPartition(e.target.checked)}
            aria-label="Simulate network partition"
          />
          <span className="dt-toggle-ui" />
          Network partition
        </label>
        <fieldset className="cap-modes" disabled={!partition}>
          <legend className="cap-legend">While partitioned, the system must choose:</legend>
          <label className="cap-radio">
            <input
              type="radio"
              name="cap-mode"
              checked={mode === "cp"}
              onChange={() => setMode("cp")}
              disabled={!partition}
            />
            CP — reject writes (stay consistent)
          </label>
          <label className="cap-radio">
            <input
              type="radio"
              name="cap-mode"
              checked={mode === "ap"}
              onChange={() => setMode("ap")}
              disabled={!partition}
            />
            AP — accept writes (stay available)
          </label>
        </fieldset>
        <MotionButtons attemptWrite={attemptWrite} resetCluster={resetCluster} />
      </div>
      <p className="cap-status" aria-live="polite">
        {status}
      </p>
      <canvas ref={canvasRef} className="cap-canvas" aria-label="CAP theorem partition demo" />
      <style>{demoChromeCss}{`
        .cap { display: flex; flex-direction: column; gap: 0.55rem; --demo-accent: #2dd4bf; }
        .cap-controls { padding: 0.75rem 1rem; border-radius: 14px; background: rgba(2,8,18,0.72); border: 1px solid rgba(45,212,191,0.28); display: flex; flex-direction: column; gap: 0.65rem; }
        .cap-modes { margin: 0; padding: 0.55rem 0.65rem 0.7rem; border: 1px dashed rgba(148,163,184,0.35); border-radius: 10px; }
        .cap-modes:disabled { opacity: 0.55; }
        .cap-legend { font-size: 0.82rem; color: #94a3b8; padding: 0 0.2rem; }
        .cap-radio { display: flex; align-items: center; gap: 0.45rem; min-height: 44px; font-size: 0.9rem; cursor: pointer; }
        .cap-status { margin: 0; font-size: 0.88rem; line-height: 1.45; color: #cbd5e1; min-height: 2.6em; }
        .cap-actions { display: flex; flex-wrap: wrap; gap: 0.5rem; }
        .cap-actions button { flex: 1 1 auto; padding: 0.55rem 0.85rem; border-radius: 10px; border: 1px solid rgba(45,212,191,0.45); background: rgba(15,23,42,0.85); color: #ecfdf5; cursor: pointer; }
        .cap-actions button.secondary { border-color: rgba(148,163,184,0.35); color: #cbd5e1; }
        .cap-canvas { width: 100%; max-width: 100%; height: min(46vw, 400px); min-height: 280px; border-radius: 18px; border: 2px solid rgba(45,212,191,0.4); box-shadow: 0 24px 64px rgba(15,118,110,0.28); background: #020617; }
        @media (max-width: 559px) {
          .cap { gap: 0.4rem; }
          .cap-controls { padding: 0.5rem 0.65rem; gap: 0.45rem; }
          .cap-legend { font-size: 0.78rem; }
          .cap-radio { min-height: 44px; font-size: 0.84rem; }
          .cap-status { min-height: 2em; font-size: 0.82rem; line-height: 1.35; }
          .cap-canvas { height: min(58vw, 268px); min-height: 220px; }
        }
      `}</style>
    </div>
  );
}