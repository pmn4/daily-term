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
const ART_BASE = `${import.meta.env.BASE_URL}art/${SLUG}/`;
const POP_SIZE = 10;
const MUTATION_RATE = 0.12;
const GEN_DURATION_S = 2.45;
const REDUCED_GEN_S = 0.22;

type EvoHabitat = "seeds" | "berries";
type Trait = "thick" | "slender";
type AnimPhase = "idle" | "feed" | "repro" | "hatch" | "fade";

type FlockSlot = { x: number; y: number };

type Bird = {
  trait: Trait;
  slot: number;
  hopPhase: number;
  alpha: number;
};

type GenAnim = {
  start: Bird[];
  end: Bird[];
  parentSlots: number[];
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

/** Ten perches across the full shore (and two on low branches), inset so sprites stay on canvas. */
function flockSlots(ww: number, hh: number): FlockSlot[] {
  const insetX = Math.max(28, ww * 0.09);
  const xSpan = ww - insetX * 2;
  const coords: [number, number][] = [
    [0.06, 0.74],
    [0.2, 0.77],
    [0.34, 0.75],
    [0.48, 0.78],
    [0.62, 0.76],
    [0.76, 0.79],
    [0.9, 0.77],
    [0.16, 0.66],
    [0.52, 0.67],
    [0.84, 0.66],
  ];
  return coords.map(([nx, ny]) => ({ x: insetX + nx * xSpan, y: ny * hh }));
}

function balancedBirds(slots: FlockSlot[]): Bird[] {
  return slots.map((_, i) => ({
    trait: i < 5 ? "thick" : "slender",
    slot: i,
    hopPhase: Math.random() * Math.PI * 2,
    alpha: 1,
  }));
}

function thickPercent(birds: Bird[]): number {
  if (!birds.length) return 0;
  const thick = birds.filter((b) => b.trait === "thick").length;
  return Math.round((thick / birds.length) * 100);
}

function nextGeneration(
  birds: Bird[],
  habitat: EvoHabitat,
  slots: FlockSlot[]
): { end: Bird[]; parentSlots: number[] } {
  const weights = birds.map((b) => fitness(b.trait, habitat));
  const total = weights.reduce((a, b) => a + b, 0) || 1;
  const pickParentIdx = () => {
    let r = Math.random() * total;
    for (let i = 0; i < birds.length; i++) {
      r -= weights[i]!;
      if (r <= 0) return i;
    }
    return birds.length - 1;
  };
  const end: Bird[] = [];
  const parentSlots: number[] = [];
  for (let i = 0; i < slots.length; i++) {
    const pIdx = pickParentIdx();
    const parent = birds[pIdx]!;
    parentSlots.push(parent.slot);
    let trait = parent.trait;
    if (Math.random() < MUTATION_RATE) trait = trait === "thick" ? "slender" : "thick";
    end.push({
      trait,
      slot: i,
      hopPhase: Math.random() * Math.PI * 2,
      alpha: 1,
    });
  }
  return { end, parentSlots };
}

function animPhase(progress: number): AnimPhase {
  if (progress < 0.32) return "feed";
  if (progress < 0.52) return "repro";
  if (progress < 0.78) return "hatch";
  return "fade";
}

function spriteForBird(trait: Trait, pecking: boolean): string {
  if (pecking) return trait === "thick" ? "finch-crack.webp" : "finch-berry.webp";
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
  const targetH = ww < 400 ? 46 : 52;
  return targetH / 175;
}

function traitStroke(trait: Trait): string {
  return trait === "thick" ? "#fb923c" : "#22d3ee";
}

/** Finch set shares aligned anchors; crack/berry sheets can differ until export normalizes height. */
function poseScale(pack: ArtPack, file: string, base: number): number {
  const ref = assetByFile(pack, "finch-thick.webp");
  const sprite = assetByFile(pack, file);
  if (!ref || !sprite) return base;
  const refH = ref.meta.height || 197;
  const h = sprite.meta.height || refH;
  return base * (refH / h);
}

function drawBirdSprite(
  ctx: CanvasRenderingContext2D,
  pack: ArtPack,
  trait: Trait,
  pecking: boolean,
  ax: number,
  ay: number,
  sc: number
): SpriteBounds | null {
  const file = spriteForBird(trait, pecking);
  const sprite = assetByFile(pack, file);
  if (!sprite) return null;
  const pSc = poseScale(pack, file, sc);
  drawSprite(ctx, sprite.img, sprite.meta, ax, ay, pSc);
  const b = spriteBounds(sprite.img, sprite.meta, ax, ay, pSc);
  ctx.strokeStyle = traitStroke(trait);
  ctx.lineWidth = Math.max(1.35, pSc * 2.4);
  ctx.beginPath();
  ctx.ellipse(ax, ay + 2 * pSc, 9 * pSc, 3.5 * pSc, 0, 0, Math.PI * 2);
  ctx.stroke();
  return b;
}

function drawFoodAtBeak(
  ctx: CanvasRenderingContext2D,
  pack: ArtPack,
  habitat: EvoHabitat,
  bounds: SpriteBounds,
  sc: number
) {
  const foodFile = habitat === "seeds" ? "fx-seeds.webp" : "fx-berries.webp";
  const food = assetByFile(pack, foodFile);
  if (!food) return;
  const fSc = sc * 0.22;
  const bx = bounds.right - 6 * sc;
  const by = bounds.top + (bounds.bottom - bounds.top) * 0.42;
  drawSprite(ctx, food.img, food.meta, bx, by, fSc);
}

export default function EvolutionaryBiologyDemo() {
  const reduced = useReducedMotion() ?? false;
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const statusElRef = useRef<HTMLParagraphElement>(null);
  const packRef = useRef<ArtPack | null>(null);
  const slotsRef = useRef<FlockSlot[]>([]);
  const reducedRef = useRef(reduced);

  const [habitat, setHabitat] = useState<EvoHabitat>("seeds");
  const [artReady, setArtReady] = useState(false);
  const sim = useRef({
    habitat: "seeds" as EvoHabitat,
    gen: 0,
    birds: [] as Bird[],
    inFlight: false,
    lastEvent: "",
    genAnim: null as GenAnim | null,
  });

  reducedRef.current = reduced;

  const publishCanvas = useCallback((canvas: HTMLCanvasElement) => {
    const s = sim.current;
    canvas.dataset.dtEvoHabitat = s.habitat;
    canvas.dataset.dtEvoGen = String(s.gen);
    canvas.dataset.dtEvoPop = String(POP_SIZE);
    canvas.dataset.dtEvoThickPct = String(thickPercent(s.birds));
    canvas.dataset.dtEvoInFlight = s.inFlight ? "1" : "0";
    canvas.dataset.dtEvoLast = s.lastEvent;
    canvas.dataset.dtEvoPose = "ready";
    canvas.dataset.dtEvoLongPct = canvas.dataset.dtEvoThickPct;
  }, []);

  const syncStatus = useCallback(() => {
    const s = sim.current;
    const text = deriveEvoStatus({
      gen: s.gen,
      pop: POP_SIZE,
      thickPct: thickPercent(s.birds),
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
    const s = sim.current;
    s.gen = 0;
    s.birds = balancedBirds(slotsRef.current);
    s.genAnim = null;
    s.inFlight = false;
    s.lastEvent = "reset — 5 thick, 5 slender";
    syncStatus();
    syncDom();
  }, [syncDom, syncStatus]);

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
    const slots = slotsRef.current.length ? slotsRef.current : flockSlots(ww, hh);
    slotsRef.current = slots;
    const margin = Math.max(10, ww * 0.035);
    const sc = birdScale(ww, hh);
    const foodX = ww * 0.1;
    const foodY = hh * 0.8;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, ww, hh);
    drawShore(ctx, pack, ww, hh);

    const foodFile = s.habitat === "seeds" ? "fx-seeds.webp" : "fx-berries.webp";
    const food = assetByFile(pack, foodFile);
    if (food) {
      const fScale = (hh * 0.11) / food.img.height;
      drawSprite(ctx, food.img, food.meta, foodX, foodY, fScale);
    }

    const progress = s.genAnim?.progress ?? 0;
    const phase = s.genAnim ? animPhase(progress) : "idle";
    const allowMotion = !reducedRef.current;
    const now = performance.now();

    let union: SpriteBounds | null = null;
    const addBounds = (b: SpriteBounds | null) => {
      if (!b) return;
      union = union
        ? {
            left: Math.min(union.left, b.left),
            top: Math.min(union.top, b.top),
            right: Math.max(union.right, b.right),
            bottom: Math.max(union.bottom, b.bottom),
          }
        : { ...b };
    };

    const slotPos = (slotIdx: number) => slots[slotIdx] ?? { x: ww * 0.5, y: hh * 0.7 };

    const drawAdult = (
      bird: Bird,
      alpha: number,
      pecking: boolean,
      scaleMul: number,
      pullToFood: number
    ) => {
      const slot = slotPos(bird.slot);
      let ax = slot.x;
      let ay = slot.y;
      if (allowMotion && phase === "idle") {
        ay += Math.sin(bird.hopPhase) * 2;
      }
      if (pecking) {
        ax += (foodX - ax) * pullToFood;
        ay += (foodY - ay) * pullToFood * 0.35;
        if (allowMotion) ay += Math.sin(now * 0.018 + bird.slot) * 2.5;
      }
      ctx.globalAlpha = alpha;
      const file = spriteForBird(bird.trait, pecking);
      const pSc = poseScale(pack, file, sc * scaleMul);
      const b = drawBirdSprite(ctx, pack, bird.trait, pecking, ax, ay, sc * scaleMul);
      ctx.globalAlpha = 1;
      if (b && pecking && file === "finch-berry.webp")
        drawFoodAtBeak(ctx, pack, s.habitat, b, pSc);
      addBounds(b);
    };

    if (s.genAnim && phase === "repro") {
      const t = (progress - 0.32) / 0.2;
      ctx.strokeStyle = "rgba(251, 191, 36, 0.75)";
      ctx.lineWidth = 1.5;
      for (let i = 0; i < s.genAnim.end.length; i++) {
        const child = s.genAnim.end[i]!;
        const parentSlot = s.genAnim.parentSlots[i] ?? child.slot;
        const p = slotPos(parentSlot);
        const cpos = slotPos(child.slot);
        ctx.beginPath();
        ctx.moveTo(p.x, p.y - 8 * sc);
        ctx.lineTo(cpos.x, cpos.y - 10 * sc);
        ctx.stroke();
        ctx.fillStyle = traitStroke(child.trait);
        ctx.beginPath();
        ctx.arc(cpos.x, cpos.y - 12 * sc, 4 * sc * t, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    if (s.genAnim && (phase === "hatch" || phase === "fade")) {
      const hatchT = Math.min(1, (progress - 0.52) / 0.26);
      for (let i = 0; i < s.genAnim.end.length; i++) {
        const child = s.genAnim.end[i]!;
        const grow = phase === "fade" ? 1 : 0.38 + hatchT * 0.62;
        drawAdult(child, 1, false, grow, 0);
      }
    }

    if (s.genAnim) {
      const eldersAlpha = phase === "fade" ? 1 - (progress - 0.78) / 0.22 : phase === "hatch" ? 0.25 : 1;
      for (const bird of s.genAnim.start) {
        const favored = fitness(bird.trait, s.habitat) >= 0.5;
        const peck = phase === "feed" && favored;
        const pull = peck ? Math.min(1, progress / 0.32) : 0;
        if (phase === "hatch" || phase === "fade") {
          drawAdult(bird, eldersAlpha, false, 1, 0);
        } else {
          drawAdult(bird, bird.alpha, peck, 1, pull * 0.18);
        }
      }
    } else {
      for (const bird of s.birds) {
        drawAdult(bird, 1, false, 1, 0);
      }
    }

    reportStageCharacterMetrics(c, union, ww, hh);

    const barW = Math.min(ww * 0.3, 128);
    const barX = ww - margin - barW;
    const barY = hh - margin - 34;
    const tp = thickPercent(s.birds);
    roundRect(ctx, barX - 4, barY - 4, barW + 8, 32, 8);
    ctx.fillStyle = "rgba(15,23,42,0.9)";
    ctx.fill();
    ctx.strokeStyle = "rgba(251,191,36,0.45)";
    ctx.stroke();
    ctx.fillStyle = "#fef3c7";
    ctx.font = `600 11px system-ui,sans-serif`;
    ctx.fillText(`Thick ${tp}%`, barX, barY + 11);
    roundRect(ctx, barX, barY + 14, barW, 10, 3);
    ctx.fillStyle = "rgba(51,65,85,0.95)";
    ctx.fill();
    ctx.fillStyle = "#fbbf24";
    roundRect(ctx, barX, barY + 14, Math.max(4, (barW * tp) / 100), 10, 3);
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
      const h = Math.max(240, cssH > 4 ? cssH : containerW * 0.72);
      const w = containerW;
      c.width = Math.round(w * dpr);
      c.height = Math.round(h * dpr);
      slotsRef.current = flockSlots(w, h);
      if (!sim.current.birds.length) sim.current.birds = balancedBirds(slotsRef.current);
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
      const motionOk = !reducedRef.current;
      if (s.genAnim) {
        const dur = reducedRef.current ? REDUCED_GEN_S : GEN_DURATION_S;
        s.genAnim.progress += dt / dur;
        if (s.genAnim.progress >= 1) {
          const before = thickPercent(s.birds);
          s.birds = s.genAnim.end;
          s.gen += 1;
          const after = thickPercent(s.birds);
          s.genAnim = null;
          s.inFlight = false;
          if (after > before + 4) s.lastEvent = `gen ${s.gen} — thick spread`;
          else if (after < before - 4) s.lastEvent = `gen ${s.gen} — slender spread`;
          else s.lastEvent = `gen ${s.gen} — mix steady`;
          syncStatus();
          syncDom();
        }
      }
      if (motionOk && !s.inFlight) {
        for (const b of s.birds) b.hopPhase += dt * 2.4;
      }
      paint();
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
    };
  }, [artReady, paint, syncDom, syncStatus]);

  const setHabitatMode = (next: EvoHabitat) => {
    const s = sim.current;
    if (s.inFlight) return;
    s.habitat = next;
    s.lastEvent =
      next === "seeds" ? "drought — thick beaks crack more" : "wet year — slender feeds faster";
    syncStatus();
    syncDom();
  };

  const runGeneration = () => {
    const s = sim.current;
    if (s.inFlight) return;
    const { end, parentSlots } = nextGeneration(s.birds, s.habitat, slotsRef.current);
    s.inFlight = true;
    s.lastEvent = "";
    s.genAnim = { start: s.birds.map((b) => ({ ...b })), end, parentSlots, progress: 0 };
    syncStatus();
    syncDom();
  };

  return (
    <div className="dt-demo-root evo">
      <canvas
        ref={canvasRef}
        className="evo-canvas"
        aria-label="Evolutionary biology demo: finch beak thickness shifts across generations as food rewards different traits."
      />
      <div className="evo-controls">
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

      <ul className="evo-html-legend" aria-label="Finch beak types">
        <li>
          <img src={`${ART_BASE}finch-thick.webp`} width={28} height={28} alt="" />
          <span className="evo-html-legend__thick">Thick — cracks seeds</span>
        </li>
        <li>
          <img src={`${ART_BASE}finch-slender.webp`} width={28} height={28} alt="" />
          <span className="evo-html-legend__slender">Slender — plucks berries</span>
        </li>
      </ul>

      <p ref={statusElRef} className="evo-status" aria-live="polite" />
      </div>
      <style>{`${demoChromeCss}
        .evo { display: flex; flex-direction: column; gap: 0.5rem; --demo-accent: #fbbf24; }
        .evo-controls { display: flex; flex-direction: column; gap: 0.5rem; }
        .evo-food { margin: 0; padding: 0.65rem 0.75rem; border-radius: 14px; background: rgba(28,20,8,0.92); border: 1px solid rgba(251,191,36,0.35); }
        .evo-legend { font-size: 0.82rem; color: #fbbf24; padding: 0 0.2rem 0.35rem; }
        .evo-radio { display: flex; align-items: center; gap: 0.45rem; min-height: 44px; font-size: 0.86rem; cursor: pointer; color: #fef3c7; }
        .evo-actions-row { display: flex; flex-wrap: wrap; gap: 0.5rem; min-height: 44px; align-items: center; }
        .evo-primary, .evo-secondary { padding: 0.55rem 0.85rem; border-radius: 10px; cursor: pointer; min-height: 44px; }
        .evo-primary { border: 1px solid rgba(251,191,36,0.55); background: rgba(120,53,15,0.9); color: #fffbeb; }
        .evo-secondary { border: 1px solid rgba(148,163,184,0.35); background: rgba(15,23,42,0.88); color: #cbd5e1; }
        .evo-html-legend { list-style: none; margin: 0; padding: 0.45rem 0.55rem; border-radius: 10px; background: rgba(15,23,42,0.88); border: 1px solid rgba(251,191,36,0.28); display: flex; flex-wrap: wrap; gap: 0.65rem 1rem; align-items: center; font-size: 11px; line-height: 1.25; color: #fef3c7; }
        .evo-html-legend li { display: flex; align-items: center; gap: 0.35rem; min-height: 28px; }
        .evo-html-legend img { width: 28px; height: 28px; object-fit: contain; image-rendering: auto; }
        .evo-html-legend__thick { color: #fdba74; }
        .evo-html-legend__slender { color: #a5f3fc; }
        .evo-status { margin: 0; font-size: 0.88rem; line-height: 1.4; color: #fde68a; min-height: 4.35em; max-height: 4.35em; overflow: hidden; }
        .evo-canvas { width: 100%; max-width: 100%; height: min(68vw, 380px); min-height: 300px; border-radius: 18px; border: 2px solid rgba(251,191,36,0.42); box-shadow: 0 24px 64px rgba(120,53,15,0.28); background: #0c0804; touch-action: manipulation; }
        @media (max-width: 559px) {
          .evo-food { padding: 0.4rem 0.55rem; }
          .evo-radio { font-size: 0.75rem; min-height: 40px; }
          .evo-canvas { height: min(50vw, 248px); min-height: 220px; max-height: 260px; }
          .evo-status { font-size: 0.8rem; min-height: 5.2em; max-height: 5.2em; }
          .evo-html-legend { flex-direction: row; flex-wrap: wrap; gap: 0.35rem 0.65rem; padding: 0.35rem 0.45rem; }
        }
      `}</style>
    </div>
  );
}