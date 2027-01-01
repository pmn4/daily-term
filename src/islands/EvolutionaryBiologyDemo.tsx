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

type EvoHabitat = "seeds" | "berries";

type Bird = { long: boolean; nx: number; ny: number };

function fitness(long: boolean, habitat: EvoHabitat): number {
  if (habitat === "seeds") return long ? 0.78 : 0.22;
  return long ? 0.22 : 0.78;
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

function seedPopulation(longPct = 50): Bird[] {
  const birds: Bird[] = [];
  for (let i = 0; i < POP_SIZE; i++) {
    const long = Math.random() * 100 < longPct;
    const col = i % 5;
    const row = Math.floor(i / 5);
    birds.push({
      long,
      nx: 0.18 + col * 0.14 + (row % 2) * 0.04,
      ny: 0.52 + row * 0.12,
    });
  }
  return birds;
}

function longPercent(birds: Bird[]): number {
  if (!birds.length) return 0;
  const n = birds.filter((b) => b.long).length;
  return Math.round((n / birds.length) * 100);
}

function nextGeneration(birds: Bird[], habitat: EvoHabitat): Bird[] {
  const weights = birds.map((b) => fitness(b.long, habitat));
  const total = weights.reduce((a, b) => a + b, 0) || 1;
  const pickParent = () => {
    let r = Math.random() * total;
    for (let i = 0; i < birds.length; i++) {
      r -= weights[i]!;
      if (r <= 0) return birds[i]!;
    }
    return birds[birds.length - 1]!;
  };
  const next: Bird[] = [];
  for (let i = 0; i < POP_SIZE; i++) {
    const parent = pickParent();
    let long = parent.long;
    if (Math.random() < MUTATION_RATE) long = !long;
    const col = i % 5;
    const row = Math.floor(i / 5);
    next.push({
      long,
      nx: 0.18 + col * 0.14 + (row % 2) * 0.04,
      ny: 0.52 + row * 0.12,
    });
  }
  return next;
}

function drawShore(ctx: CanvasRenderingContext2D, pack: ArtPack, ww: number, hh: number) {
  const bg = assetByFile(pack, "bg-1-shore.webp");
  if (!bg) return;
  const scale = Math.max(ww / bg.img.width, hh / bg.img.height) * 1.04;
  const dw = bg.img.width * scale;
  const dh = bg.img.height * scale;
  ctx.drawImage(bg.img, (ww - dw) / 2, hh - dh, dw, dh);
}

export default function EvolutionaryBiologyDemo() {
  const reduced = useReducedMotion() ?? false;
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const statusElRef = useRef<HTMLParagraphElement>(null);
  const packRef = useRef<ArtPack | null>(null);
  const boundsRef = useRef<SpriteBounds | null>(null);
  const genTimerRef = useRef<ReturnType<typeof window.setTimeout> | null>(null);
  const genTokenRef = useRef(0);

  const [habitat, setHabitat] = useState<EvoHabitat>("seeds");
  const [artReady, setArtReady] = useState(false);
  const sim = useRef({
    habitat: "seeds" as EvoHabitat,
    gen: 0,
    birds: seedPopulation(50),
    inFlight: false,
    lastEvent: "",
    dnaPulse: 0,
  });

  const publishCanvas = useCallback((canvas: HTMLCanvasElement) => {
    const s = sim.current;
    const lp = longPercent(s.birds);
    canvas.dataset.dtEvoHabitat = s.habitat;
    canvas.dataset.dtEvoGen = String(s.gen);
    canvas.dataset.dtEvoPop = String(s.birds.length);
    canvas.dataset.dtEvoLongPct = String(lp);
    canvas.dataset.dtEvoInFlight = s.inFlight ? "1" : "0";
    canvas.dataset.dtEvoLast = s.lastEvent;
    canvas.dataset.dtEvoPose = "ready";
  }, []);

  const syncStatus = useCallback(() => {
    const s = sim.current;
    const text = deriveEvoStatus({
      gen: s.gen,
      pop: s.birds.length,
      longPct: longPercent(s.birds),
      habitat: s.habitat,
      inFlight: s.inFlight,
      lastEvent: s.lastEvent,
    });
    if (statusElRef.current) statusElRef.current.textContent = text;
    const c = canvasRef.current;
    if (c) publishCanvas(c);
  }, [publishCanvas]);

  const syncDom = useCallback(() => {
    const s = sim.current;
    setHabitat(s.habitat);
  }, []);

  const clearGenTimer = useCallback(() => {
    if (genTimerRef.current !== null) {
      window.clearTimeout(genTimerRef.current);
      genTimerRef.current = null;
    }
  }, []);

  const resetSim = useCallback(() => {
    clearGenTimer();
    genTokenRef.current += 1;
    const s = sim.current;
    s.gen = 0;
    s.birds = seedPopulation(50);
    s.inFlight = false;
    s.lastEvent = "flock reset — equal mix of beak shapes";
    s.dnaPulse = 0;
    syncStatus();
    syncDom();
  }, [clearGenTimer, syncDom, syncStatus]);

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

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, ww, hh);
    drawShore(ctx, pack, ww, hh);

    const margin = Math.max(8, ww * 0.04);
    const foodFile = s.habitat === "seeds" ? "fx-seeds.webp" : "fx-berries.webp";
    const food = assetByFile(pack, foodFile);
    const floorY = hh * 0.88;
    if (food) {
      const fScale = (hh * 0.14) / food.img.height;
      const fx = margin + food.img.width * fScale * 0.45;
      drawSprite(ctx, food.img, food.meta, fx, floorY, fScale);
    }

    const miniScale = (hh * (ww < 400 ? 0.09 : 0.1)) / 180;
    let union: SpriteBounds | null = null;
    for (const bird of s.birds) {
      const file = bird.long ? "finch-long.webp" : "finch-short.webp";
      const sprite = assetByFile(pack, file);
      if (!sprite) continue;
      const bx = bird.nx * ww;
      const by = bird.ny * hh;
      drawSprite(ctx, sprite.img, sprite.meta, bx, by, miniScale);
      const b = spriteBounds(sprite.img, sprite.meta, bx, by, miniScale);
      if (!union) union = { ...b };
      else {
        union.left = Math.min(union.left, b.left);
        union.top = Math.min(union.top, b.top);
        union.right = Math.max(union.right, b.right);
        union.bottom = Math.max(union.bottom, b.bottom);
      }
    }

    const heroFile =
      s.habitat === "seeds"
        ? longPercent(s.birds) >= 50
          ? "finch-crack.webp"
          : "finch-short.webp"
        : longPercent(s.birds) <= 50
          ? "finch-berry.webp"
          : "finch-long.webp";
    const hero = assetByFile(pack, heroFile);
    const heroX = ww * 0.62;
    const heroScale = (hh * (ww < 400 ? 0.34 : 0.38)) / 220;
    if (hero) {
      drawSprite(ctx, hero.img, hero.meta, heroX, floorY, heroScale);
      const hb = spriteBounds(hero.img, hero.meta, heroX, floorY, heroScale);
      union = union
        ? {
            left: Math.min(union.left, hb.left),
            top: Math.min(union.top, hb.top),
            right: Math.max(union.right, hb.right),
            bottom: Math.max(union.bottom, hb.bottom),
          }
        : hb;
    }

    boundsRef.current = union;
    reportStageCharacterMetrics(c, union, ww, hh);

    const dna = assetByFile(pack, "fx-dna.webp");
    if (dna && s.dnaPulse > 0) {
      const sc = (hh * 0.12 * s.dnaPulse) / dna.img.height;
      const dx = ww * 0.42;
      const dy = hh * 0.28;
      ctx.globalAlpha = 0.35 + 0.55 * s.dnaPulse;
      drawSprite(ctx, dna.img, dna.meta, dx, dy, sc);
      ctx.globalAlpha = 1;
    }

    const barW = Math.min(ww * 0.42, 168);
    const barX = ww - margin - barW;
    const barY = margin + 2;
    roundRect(ctx, barX - 4, barY - 4, barW + 8, 36, 8);
    ctx.fillStyle = "rgba(15,23,42,0.88)";
    ctx.fill();
    ctx.strokeStyle = "rgba(251,191,36,0.45)";
    ctx.stroke();
    ctx.fillStyle = "#fef3c7";
    ctx.font = `600 ${ww < 400 ? 9 : 10}px system-ui,sans-serif`;
    ctx.textAlign = "left";
    ctx.fillText(`Long beaks ${longPercent(s.birds)}%`, barX, barY + 12);
    const fillW = (barW * longPercent(s.birds)) / 100;
    ctx.fillStyle = "rgba(51,65,85,0.95)";
    roundRect(ctx, barX, barY + 16, barW, 10, 3);
    ctx.fill();
    ctx.fillStyle = "#fbbf24";
    roundRect(ctx, barX, barY + 16, Math.max(4, fillW), 10, 3);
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
      clearGenTimer();
    };
  }, [clearGenTimer]);

  useEffect(() => {
    if (artReady) syncStatus();
  }, [artReady, syncStatus]);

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
      paint();
    };
    resize();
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
      paint();
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
    };
  }, [artReady, paint]);

  const setHabitatMode = (next: EvoHabitat) => {
    const s = sim.current;
    if (s.inFlight) return;
    s.habitat = next;
    s.lastEvent =
      next === "seeds"
        ? "drought brought hard seeds — long beaks earn more meals"
        : "wet season berries — short beaks feed faster";
    syncStatus();
    syncDom();
  };

  const runGeneration = () => {
    const s = sim.current;
    if (s.inFlight) return;
    clearGenTimer();
    const token = ++genTokenRef.current;
    const before = longPercent(s.birds);
    s.inFlight = true;
    s.dnaPulse = 1;
    s.lastEvent = "";
    syncStatus();
    syncDom();
    const delay = reduced ? 80 : 520;
    genTimerRef.current = window.setTimeout(() => {
      genTimerRef.current = null;
      if (token !== genTokenRef.current) return;
      const afterBirds = nextGeneration(s.birds, s.habitat);
      s.birds = afterBirds;
      s.gen += 1;
      s.inFlight = false;
      const after = longPercent(afterBirds);
      if (after > before + 4) s.lastEvent = `generation ${s.gen} — long beaks spread`;
      else if (after < before - 4) s.lastEvent = `generation ${s.gen} — short beaks spread`;
      else s.lastEvent = `generation ${s.gen} — mix held steady`;
      syncStatus();
      syncDom();
    }, delay);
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
          Hard seeds — slender beaks crack more
        </label>
        <label className="evo-radio">
          <input
            type="radio"
            name="evo-food"
            checked={habitat === "berries"}
            onChange={() => setHabitatMode("berries")}
          />
          Soft berries — stubby beaks pluck faster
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
        aria-label="Evolutionary biology demo: finch beak shapes shift across generations as food rewards different traits."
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