import { useCallback, useEffect, useRef, useState } from "react";
import { useReducedMotion } from "motion/react";
import { demoChromeCss } from "./demo-chrome";
import { getCanvasDpr } from "../lib/canvas-dpr";
import { deriveEvoStatus } from "../lib/evolutionary-biology-status.mjs";
import {
  assetByFile,
  drawSprite,
  loadArtPack,
  reportStageCharacterMetrics,
  spriteBounds,
  type ArtPack,
  type SpriteBounds,
} from "./art-pack";

const SLUG = "evolutionary-biology";
const POP_SIZE = 10;
const MUTATION_RATE = 0.12;
const GEN_DURATION_S = 1.85;
const REDUCED_GEN_S = 0.14;

type EvoHabitat = "seeds" | "berries";
type Trait = "thick" | "slender";

type FlockSlot = { x: number; y: number };

type Bird = {
  trait: Trait;
  slot: number;
  hopPhase: number;
  peck: number;
  alpha: number;
};

type GenAnim = {
  start: Bird[];
  end: Bird[];
  progress: number;
};

function fitness(trait: Trait, habitat: EvoHabitat): number {
  if (habitat === "seeds") return trait === "thick" ? 0.78 : 0.22;
  return trait === "thick" ? 0.22 : 0.78;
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

/** Ground-level perches — scattered, not grid rows over water. */
function flockSlots(ww: number, hh: number): FlockSlot[] {
  const coords: [number, number][] = [
    [0.13, 0.72],
    [0.21, 0.68],
    [0.29, 0.74],
    [0.37, 0.7],
    [0.45, 0.75],
    [0.53, 0.69],
    [0.61, 0.74],
    [0.69, 0.71],
    [0.77, 0.75],
    [0.85, 0.7],
  ];
  return coords.map(([nx, ny]) => ({ x: nx * ww, y: ny * hh }));
}

function balancedBirds(slots: FlockSlot[]): Bird[] {
  return slots.map((_, i) => ({
    trait: i < 5 ? "thick" : "slender",
    slot: i,
    hopPhase: Math.random() * Math.PI * 2,
    peck: 0,
    alpha: 1,
  }));
}

function thickPercent(birds: Bird[]): number {
  const thick = birds.filter((b) => b.trait === "thick").length;
  return Math.round((thick / birds.length) * 100);
}

function nextGeneration(birds: Bird[], habitat: EvoHabitat, slots: FlockSlot[]): Bird[] {
  const weights = birds.map((b) => fitness(b.trait, habitat));
  const total = weights.reduce((a, b) => a + b, 0) || 1;
  const pickParent = () => {
    let r = Math.random() * total;
    for (let i = 0; i < birds.length; i++) {
      r -= weights[i]!;
      if (r <= 0) return birds[i]!;
    }
    return birds[birds.length - 1]!;
  };
  return slots.map((_, i) => {
    const parent = pickParent();
    let trait = parent.trait;
    if (Math.random() < MUTATION_RATE) trait = trait === "thick" ? "slender" : "thick";
    return {
      trait,
      slot: i,
      hopPhase: Math.random() * Math.PI * 2,
      peck: 0,
      alpha: 1,
    };
  });
}

function spriteForBird(trait: Trait, pecking: boolean, habitat: EvoHabitat): string {
  if (pecking) {
    return trait === "thick" ? "finch-crack.webp" : "finch-berry.webp";
  }
  return trait === "thick" ? "finch-thick.webp" : "finch-slender.webp";
}

function drawShore(ctx: CanvasRenderingContext2D, pack: ArtPack, ww: number, hh: number) {
  const bg = assetByFile(pack, "bg-1-shore.webp");
  if (!bg) return;
  const scale = Math.max(ww / bg.img.width, hh / bg.img.height) * 1.04;
  const dw = bg.img.width * scale;
  const dh = bg.img.height * scale;
  ctx.drawImage(bg.img, (ww - dw) / 2, hh - dh, dw, dh);
}

function birdScale(ww: number, hh: number): number {
  // ~40px ink height at 390px-wide canvas (hh ~250).
  return (hh * (ww < 400 ? 0.17 : 0.16)) / 200;
}

function drawLegend(ctx: CanvasRenderingContext2D, pack: ArtPack, ww: number, margin: number, sc: number) {
  const boxY = margin + 2;
  const lh = 34;
  roundRect(ctx, margin - 4, boxY - 4, Math.min(ww * 0.52, 200), lh, 8);
  ctx.fillStyle = "rgba(15,23,42,0.9)";
  ctx.fill();
  ctx.strokeStyle = "rgba(251,191,36,0.4)";
  ctx.stroke();
  ctx.font = `600 ${ww < 400 ? 8 : 9}px system-ui,sans-serif`;
  ctx.fillStyle = "#fef3c7";
  ctx.textAlign = "left";
  const thick = assetByFile(pack, "finch-thick.webp");
  const slender = assetByFile(pack, "finch-slender.webp");
  const iconSc = sc * 0.55;
  let tx = margin + 4;
  const ty = boxY + lh - 8;
  if (thick) {
    drawSprite(ctx, thick.img, thick.meta, tx, ty, iconSc);
    tx += 22;
    ctx.fillText("Thick cracks seeds", tx, boxY + 12);
    tx += ww < 400 ? 86 : 92;
  }
  if (slender) {
    drawSprite(ctx, slender.img, slender.meta, tx, ty, iconSc);
    tx += 22;
    ctx.fillText("Slender plucks berries", tx, boxY + 22);
  }
}

export default function EvolutionaryBiologyDemo() {
  const reduced = useReducedMotion() ?? false;
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const statusElRef = useRef<HTMLParagraphElement>(null);
  const packRef = useRef<ArtPack | null>(null);
  const slotsRef = useRef<FlockSlot[]>([]);
  const genTokenRef = useRef(0);

  const [habitat, setHabitat] = useState<EvoHabitat>("seeds");
  const [artReady, setArtReady] = useState(false);
  const sim = useRef({
    habitat: "seeds" as EvoHabitat,
    gen: 0,
    birds: [] as Bird[],
    inFlight: false,
    lastEvent: "",
    dnaPulse: 0,
    genAnim: null as GenAnim | null,
    feedPulse: 0,
  });

  const publishCanvas = useCallback((canvas: HTMLCanvasElement) => {
    const s = sim.current;
    // Status line only updates at generation boundaries — keep dataset aligned with s.birds until then.
    const birds = s.birds;
    canvas.dataset.dtEvoHabitat = s.habitat;
    canvas.dataset.dtEvoGen = String(s.gen);
    canvas.dataset.dtEvoPop = String(POP_SIZE);
    canvas.dataset.dtEvoThickPct = String(thickPercent(birds));
    canvas.dataset.dtEvoInFlight = s.inFlight ? "1" : "0";
    canvas.dataset.dtEvoLast = s.lastEvent;
    canvas.dataset.dtEvoPose = "ready";
    // Legacy key some gates may still read during transition
    canvas.dataset.dtEvoLongPct = canvas.dataset.dtEvoThickPct;
  }, []);

  const syncStatus = useCallback(() => {
    const s = sim.current;
    const birds = s.birds;
    const text = deriveEvoStatus({
      gen: s.gen,
      pop: POP_SIZE,
      thickPct: thickPercent(birds),
      habitat: s.habitat,
      inFlight: s.inFlight,
      lastEvent: s.lastEvent,
    });
    if (statusElRef.current) statusElRef.current.textContent = text;
    const c = canvasRef.current;
    if (c) publishCanvas(c);
  }, [publishCanvas]);

  const syncDom = useCallback(() => {
    setHabitat(sim.current.habitat);
  }, []);

  const resetSim = useCallback(() => {
    genTokenRef.current += 1;
    const s = sim.current;
    const slots = slotsRef.current;
    s.gen = 0;
    s.birds = balancedBirds(slots);
    s.genAnim = null;
    s.inFlight = false;
    s.lastEvent = "flock reset — five thick and five slender beaks";
    s.dnaPulse = 0;
    s.feedPulse = 0;
    syncStatus();
    syncDom();
  }, [syncDom, syncStatus]);

  const drawBirdAt = (
    ctx: CanvasRenderingContext2D,
    pack: ArtPack,
    bird: Bird,
    slots: FlockSlot[],
    sc: number,
    habitat: EvoHabitat,
    phase: "idle" | "feed" | "repro" | "replace",
    progress: number,
    favored: boolean,
    foodAnchorX: number,
    now: number
  ): SpriteBounds | null => {
    const slot = slots[bird.slot];
    if (!slot) return null;
    let ax = slot.x;
    let ay = slot.y;
    const hop = Math.sin(bird.hopPhase) * 2.5;
    ay += hop;
    let pecking = false;
    if (phase === "feed" && favored) {
      pecking = true;
      const foodPull = Math.min(1, progress / 0.42);
      ax += (foodAnchorX - ax) * foodPull * 0.14;
      const peckWave = Math.sin(now * 0.022 + bird.slot) * 3;
      ay += peckWave - 2;
    }
    const file = spriteForBird(bird.trait, pecking, habitat);
    const sprite = assetByFile(pack, file);
    if (!sprite) return null;
    ctx.globalAlpha = bird.alpha;
    drawSprite(ctx, sprite.img, sprite.meta, ax, ay, sc);
    ctx.globalAlpha = 1;
    return spriteBounds(sprite.img, sprite.meta, ax, ay, sc);
  };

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
    const slots = slotsRef.current;
    if (!slots.length) slotsRef.current = flockSlots(ww, hh);
    const margin = Math.max(8, ww * 0.04);
    const sc = birdScale(ww, hh);

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, ww, hh);
    drawShore(ctx, pack, ww, hh);

    const foodFile = s.habitat === "seeds" ? "fx-seeds.webp" : "fx-berries.webp";
    const food = assetByFile(pack, foodFile);
    const foodX = margin + 28;
    const foodY = hh * 0.78;
    if (food) {
      const fScale = (hh * 0.13) / food.img.height;
      drawSprite(ctx, food.img, food.meta, foodX, foodY, fScale);
    }

    drawLegend(ctx, pack, ww, margin, sc);

    const genProgress = s.genAnim?.progress ?? 0;
    let phase: "idle" | "feed" | "repro" | "replace" = "idle";
    if (s.genAnim) {
      if (genProgress < 0.42) phase = "feed";
      else if (genProgress < 0.68) phase = "repro";
      else phase = "replace";
    }

    let union: SpriteBounds | null = null;
    const addBounds = (b: SpriteBounds | null) => {
      if (!b) return;
      if (!union) union = { ...b };
      else {
        union = {
          left: Math.min(union.left, b.left),
          top: Math.min(union.top, b.top),
          right: Math.max(union.right, b.right),
          bottom: Math.max(union.bottom, b.bottom),
        };
      }
    };

    const now = performance.now();
    const drawSet = (birds: Bird[], alphaScale: number) => {
      for (const bird of birds) {
        const favored = fitness(bird.trait, s.habitat) >= 0.5;
        const drawBird = { ...bird, alpha: bird.alpha * alphaScale };
        const b = drawBirdAt(
          ctx,
          pack,
          drawBird,
          slots,
          sc,
          s.habitat,
          phase,
          genProgress,
          favored,
          foodX,
          now
        );
        addBounds(b);
      }
    };

    if (s.genAnim && phase === "replace") {
      const blend = (genProgress - 0.68) / 0.32;
      drawSet(
        s.genAnim.start.map((b) => ({ ...b, alpha: 1 - blend })),
        1
      );
      drawSet(
        s.genAnim.end.map((b) => ({ ...b, alpha: blend })),
        1
      );
    } else {
      const birds = s.genAnim?.start ?? s.birds;
      drawSet(birds, 1);
    }

    reportStageCharacterMetrics(c, union, ww, hh);

    const dna = assetByFile(pack, "fx-dna.webp");
    if (dna && (s.dnaPulse > 0 || phase === "repro")) {
      const pulse = phase === "repro" ? 0.5 + 0.5 * Math.sin(genProgress * 18) : s.dnaPulse;
      const dSc = (hh * 0.11 * pulse) / dna.img.height;
      ctx.globalAlpha = 0.4 + 0.45 * pulse;
      drawSprite(ctx, dna.img, dna.meta, ww * 0.48, hh * 0.32, dSc);
      ctx.globalAlpha = 1;
    }

    const barW = Math.min(ww * 0.38, 156);
    const barX = ww - margin - barW;
    const barY = margin + 2;
    const tp = thickPercent(s.birds);
    roundRect(ctx, barX - 4, barY - 4, barW + 8, 36, 8);
    ctx.fillStyle = "rgba(15,23,42,0.88)";
    ctx.fill();
    ctx.strokeStyle = "rgba(251,191,36,0.45)";
    ctx.stroke();
    ctx.fillStyle = "#fef3c7";
    ctx.font = `600 ${ww < 400 ? 9 : 10}px system-ui,sans-serif`;
    ctx.fillText(`Thick beaks ${tp}%`, barX, barY + 12);
    roundRect(ctx, barX, barY + 16, barW, 10, 3);
    ctx.fillStyle = "rgba(51,65,85,0.95)";
    ctx.fill();
    ctx.fillStyle = "#fbbf24";
    roundRect(ctx, barX, barY + 16, Math.max(4, (barW * tp) / 100), 10, 3);
    ctx.fill();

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
    };
  }, []);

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
      slotsRef.current = flockSlots(w, h);
      if (!sim.current.birds.length) {
        sim.current.birds = balancedBirds(slotsRef.current);
      }
      paint();
    };
    resize();
    syncStatus();
    const ro = new ResizeObserver(() => requestAnimationFrame(resize));
    if (host) ro.observe(host);
    ro.observe(c);
    let raf = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const s = sim.current;
      if (s.dnaPulse > 0) s.dnaPulse = Math.max(0, s.dnaPulse - dt * 1.4);
      if (s.genAnim) {
        const dur = reduced ? REDUCED_GEN_S : GEN_DURATION_S;
        s.genAnim.progress += dt / dur;
        if (s.genAnim.progress >= 1) {
          const before = thickPercent(s.birds);
          s.birds = s.genAnim.end;
          s.gen += 1;
          const after = thickPercent(s.birds);
          s.genAnim = null;
          s.inFlight = false;
          if (after > before + 4) s.lastEvent = `generation ${s.gen} — thick beaks spread`;
          else if (after < before - 4) s.lastEvent = `generation ${s.gen} — slender beaks spread`;
          else s.lastEvent = `generation ${s.gen} — mix held steady`;
          syncStatus();
          syncDom();
        }
      }
      const hopBirds = s.genAnim?.start ?? s.birds;
      for (const b of hopBirds) {
        if (!s.inFlight || s.genAnim) b.hopPhase += dt * 2.6;
      }
      paint();
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [artReady, paint, reduced, syncDom, syncStatus]);

  const setHabitatMode = (next: EvoHabitat) => {
    const s = sim.current;
    if (s.inFlight) return;
    s.habitat = next;
    s.lastEvent =
      next === "seeds"
        ? "drought hardened seeds — thick beaks earn more meals"
        : "wet-season berries — slender beaks feed faster";
    syncStatus();
    syncDom();
  };

  const runGeneration = () => {
    const s = sim.current;
    if (s.inFlight) return;
    genTokenRef.current += 1;
    const end = nextGeneration(s.birds, s.habitat, slotsRef.current);
    s.inFlight = true;
    s.lastEvent = "";
    s.dnaPulse = 0.8;
    s.genAnim = { start: s.birds.map((b) => ({ ...b })), end, progress: 0 };
    if (reduced) s.genAnim.progress = 0;
    syncStatus();
    syncDom();
  };

  return (
    <div className="dt-demo-root evo">
      <fieldset className="evo-food">
        <legend className="evo-legend">Food on the island</legend>
        <label className="evo-radio">
          <input
            type="radio"
            name="evo-food"
            checked={habitat === "seeds"}
            onChange={() => setHabitatMode("seeds")}
          />
          Hard seeds — thick beaks crack shells
        </label>
        <label className="evo-radio">
          <input
            type="radio"
            name="evo-food"
            checked={habitat === "berries"}
            onChange={() => setHabitatMode("berries")}
          />
          Soft berries — slender beaks pluck faster
        </label>
      </fieldset>

      <div className="evo-actions-row">
        <button type="button" className="evo-primary" onClick={runGeneration}>
          Run generation
        </button>
        <button type="button" className="evo-secondary" onClick={resetSim}>
          Reset flock
        </button>
      </div>

      <canvas
        ref={canvasRef}
        className="evo-canvas"
        aria-label="Evolutionary biology demo: finch beak thickness shifts across generations as food rewards different traits."
      />
      <p ref={statusElRef} className="evo-status" aria-live="polite" />
      <style>{`${demoChromeCss}
        .evo { display: flex; flex-direction: column; gap: 0.55rem; --demo-accent: #fbbf24; }
        .evo-food { margin: 0; padding: 0.65rem 0.75rem; border-radius: 14px; background: rgba(28,20,8,0.92); border: 1px solid rgba(251,191,36,0.35); }
        .evo-legend { font-size: 0.82rem; color: #fbbf24; padding: 0 0.2rem 0.35rem; }
        .evo-radio { display: flex; align-items: center; gap: 0.45rem; min-height: 44px; font-size: 0.86rem; cursor: pointer; color: #fef3c7; }
        .evo-actions-row { display: flex; flex-wrap: wrap; gap: 0.5rem; min-height: 44px; align-items: center; }
        .evo-primary, .evo-secondary { padding: 0.55rem 0.85rem; border-radius: 10px; cursor: pointer; min-height: 44px; }
        .evo-primary { border: 1px solid rgba(251,191,36,0.55); background: rgba(120,53,15,0.9); color: #fffbeb; }
        .evo-secondary { border: 1px solid rgba(148,163,184,0.35); background: rgba(15,23,42,0.88); color: #cbd5e1; }
        .evo-status { margin: 0; font-size: 0.88rem; line-height: 1.45; color: #fde68a; min-height: 4.35em; max-height: 4.35em; overflow: hidden; }
        .evo-canvas { width: 100%; max-width: 100%; height: min(46vw, 400px); min-height: 280px; border-radius: 18px; border: 2px solid rgba(251,191,36,0.42); box-shadow: 0 24px 64px rgba(120,53,15,0.28); background: #0c0804; touch-action: manipulation; }
        @media (max-width: 559px) {
          .evo-food { padding: 0.45rem 0.6rem; }
          .evo-radio { font-size: 0.78rem; }
          .evo-canvas { height: min(54vw, 248px); min-height: 200px; }
        }
      `}</style>
    </div>
  );
}