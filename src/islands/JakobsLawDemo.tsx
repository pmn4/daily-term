import { useCallback, useEffect, useRef, useState } from "react";
import gsap from "gsap";
import { useReducedMotion } from "motion/react";
import { demoChromeCss } from "./demo-chrome";
import { getCanvasDpr } from "../lib/canvas-dpr";
import {
  assetByFile,
  drawSprite,
  loadArtPack,
  reportStageCharacterMetrics,
  spriteBounds,
  type ArtPack,
  type SpriteBounds,
} from "./art-pack";

const SLUG = "jakobs-law";
export type JlChromeMode = "novel" | "familiar";

type HitRect = { id: string; x: number; y: number; w: number; h: number; cx: number; cy: number };

type SceneLayout = {
  mode: JlChromeMode;
  browser: { x: number; y: number; w: number; h: number };
  cart: HitRect;
  decoy: HitRect | null;
  menu: HitRect | null;
  charX: number;
  charFloor: number;
  charScale: number;
  stepsNeeded: number;
};

function hitRect(id: string, x: number, y: number, w: number, h: number): HitRect {
  return { id, x, y, w, h, cx: x + w / 2, cy: y + h / 2 };
}

/** Grow hit targets around their centre so touch taps meet the 44px minimum. */
function ensureMinTouchTarget(r: HitRect, min: number): HitRect {
  if (r.w >= min && r.h >= min) return r;
  const w = Math.max(r.w, min);
  const h = Math.max(r.h, min);
  return hitRect(r.id, r.cx - w / 2, r.cy - h / 2, w, h);
}

/** Extra tap slop on narrow stages without changing drawn chrome. */
function canvasHitPad(ww: number) {
  return ww < 420 ? 10 : ww < 560 ? 6 : 0;
}

function pointInHit(pt: { x: number; y: number }, h: HitRect, pad: number) {
  return (
    pt.x >= h.x - pad &&
    pt.x <= h.x + h.w + pad &&
    pt.y >= h.y - pad &&
    pt.y <= h.y + h.h + pad
  );
}

/** Layout chrome so cart respects (or breaks) cross-site mental models. */
function layoutScene(ww: number, hh: number, mode: JlChromeMode): SceneLayout {
  const browserW = Math.min(Math.max(ww * 0.58, 168), 320);
  const browserH = Math.min(hh * 0.62, Math.max(176, hh * 0.58));
  const browserX = Math.max(8, ww - browserW - 10);
  const browserY = Math.max(10, hh * 0.12);
  const barH = Math.round(Math.min(22, browserH * 0.12));
  const navH = Math.round(Math.min(34, browserH * 0.2));
  const pad = 10;
  const icon = Math.max(22, Math.min(32, browserW * 0.1));

  const contentTop = browserY + barH + navH + 8;
  const contentH = browserH - barH - navH - 16;

  let cart: HitRect;
  let decoy: HitRect | null = null;
  let menu: HitRect | null = null;
  let stepsNeeded = 1;

  if (mode === "familiar") {
    cart = hitRect(
      "cart",
      browserX + browserW - pad - icon,
      browserY + barH + (navH - icon) / 2,
      icon,
      icon
    );
    stepsNeeded = 1;
  } else {
    decoy = hitRect(
      "decoy",
      browserX + browserW - pad - icon * 1.1,
      browserY + barH + (navH - icon) / 2,
      icon,
      icon
    );
    menu = hitRect(
      "menu",
      browserX + pad,
      browserY + barH + (navH - icon) / 2,
      icon,
      icon
    );
    cart = hitRect(
      "cart",
      browserX + pad + 4,
      contentTop + contentH - icon - pad,
      icon + 4,
      icon + 4
    );
    stepsNeeded = 3;
  }

  const touchMin = 44;
  cart = ensureMinTouchTarget(cart, touchMin);
  if (decoy) decoy = ensureMinTouchTarget(decoy, touchMin);
  if (menu) menu = ensureMinTouchTarget(menu, touchMin);

  const anchorX = 134;
  const spriteFootY = 293;
  const spriteW = 247;
  const margin = 10;
  // Foreground figure beside the mockup: feet on the canvas floor, not on the backdrop chair.
  const maxScaleByWidth = (browserX - margin * 2) / spriteW;
  const maxScaleByHeight = (hh * 0.58) / spriteFootY;
  const charScale = Math.max(0.44, Math.min(maxScaleByWidth, maxScaleByHeight, 0.9));
  const charX = anchorX * charScale + margin;
  const charFloor = hh - margin;

  return {
    mode,
    browser: { x: browserX, y: browserY, w: browserW, h: browserH },
    cart,
    decoy,
    menu,
    charX,
    charFloor: hh * 0.93,
    charScale,
    stepsNeeded,
  };
}

export function deriveJlStatus(
  mode: JlChromeMode,
  phase: "idle" | "searching" | "found",
  layout: SceneLayout | null,
  step: number,
  missteps: number,
  inFlight: boolean
) {
  const modeLabel = mode === "novel" ? "Novel chrome" : "Familiar patterns";
  if (!layout) return `${modeLabel} — loading scene…`;
  const prog =
    phase === "found"
      ? `Found cart in ${step} step${step === 1 ? "" : "s"}`
      : `Step ${Math.min(step, layout.stepsNeeded)}/${layout.stepsNeeded}`;
  const miss = missteps > 0 ? ` · ${missteps} misstep${missteps === 1 ? "" : "s"}` : "";
  if (inFlight || phase === "searching") {
  const hunting =
    mode === "novel"
      ? "— user expects top-right cart like every other shop"
      : "— cart sits where Amazon trained them to look";
    return `${modeLabel} · ${prog}${miss} · ${inFlight ? "1" : "0"} in flight ${hunting}`;
  }
  if (phase === "found") {
    const tail =
      mode === "novel"
        ? "familiarity debt: reinventing chrome taxes every visit"
        : "matched mental model; task finished without guesswork";
    return `${modeLabel} · ${prog}${miss} — ${tail}`;
  }
  return `${modeLabel} · ${prog}${miss} — Tap Find cart, the canvas cart, or Reset`;
}

function poseFor(phase: "idle" | "searching" | "found", missteps: number, step: number, stepsNeeded: number): string {
  if (phase === "found") return step <= 1 && missteps === 0 ? "user-confident.webp" : "user-relieved.webp";
  if (phase === "searching") {
    if (missteps > 0) return "user-surprised.webp";
    if (step > 1) return "user-reach.webp";
    return "user-confused.webp";
  }
  return stepsNeeded > 1 ? "user-confused.webp" : "user-calm.webp";
}

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  radius: number
) {
  const rr = Math.min(radius, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

function drawCartIcon(ctx: CanvasRenderingContext2D, r: HitRect, highlight: "none" | "ok" | "bad") {
  const stroke =
    highlight === "ok" ? "rgba(52,211,153,0.95)" : highlight === "bad" ? "rgba(248,113,113,0.95)" : "rgba(148,163,184,0.5)";
  ctx.fillStyle = highlight === "bad" ? "rgba(127,29,29,0.35)" : "rgba(30,41,59,0.92)";
  roundRect(ctx, r.x, r.y, r.w, r.h, 8);
  ctx.fill();
  ctx.strokeStyle = stroke;
  ctx.lineWidth = highlight === "none" ? 1.2 : 2;
  roundRect(ctx, r.x, r.y, r.w, r.h, 8);
  ctx.stroke();
  ctx.strokeStyle = highlight === "ok" ? "#6ee7b7" : highlight === "bad" ? "#fecaca" : "#a5b4fc";
  ctx.lineWidth = 1.6;
  const cx = r.cx;
  const cy = r.cy + 1;
  ctx.beginPath();
  ctx.moveTo(cx - r.w * 0.22, cy - r.h * 0.08);
  ctx.lineTo(cx + r.w * 0.22, cy - r.h * 0.08);
  ctx.lineTo(cx + r.w * 0.14, cy + r.h * 0.16);
  ctx.lineTo(cx - r.w * 0.18, cy + r.h * 0.16);
  ctx.closePath();
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(cx - r.w * 0.12, cy + r.h * 0.22, r.w * 0.06, 0, Math.PI * 2);
  ctx.arc(cx + r.w * 0.12, cy + r.h * 0.22, r.w * 0.06, 0, Math.PI * 2);
  ctx.stroke();
}

function drawBackdrop(ctx: CanvasRenderingContext2D, pack: ArtPack, ww: number, hh: number) {
  const bg = assetByFile(pack, "bg-1-office.webp");
  if (!bg) return;
  const scale = Math.max(ww / bg.img.width, hh / bg.img.height) * 1.05;
  const dw = bg.img.width * scale;
  const dh = bg.img.height * scale;
  ctx.drawImage(bg.img, (ww - dw) / 2, hh - dh, dw, dh);
}

function drawBrowser(ctx: CanvasRenderingContext2D, layout: SceneLayout, flashId: string | null) {
  const { browser: b, mode } = layout;
  roundRect(ctx, b.x - 3, b.y - 3, b.w + 6, b.h + 6, 16);
  ctx.fillStyle = "#0f172a";
  ctx.fill();
  ctx.strokeStyle = "rgba(129,140,248,0.45)";
  ctx.lineWidth = 2;
  roundRect(ctx, b.x - 3, b.y - 3, b.w + 6, b.h + 6, 16);
  ctx.stroke();

  const screenGrad = ctx.createLinearGradient(b.x, b.y, b.x, b.y + b.h);
  screenGrad.addColorStop(0, "#1e293b");
  screenGrad.addColorStop(1, "#0b1220");
  ctx.fillStyle = screenGrad;
  roundRect(ctx, b.x, b.y, b.w, b.h, 14);
  ctx.fill();

  ctx.save();
  roundRect(ctx, b.x, b.y, b.w, b.h, 14);
  ctx.clip();

  const barH = Math.min(22, b.h * 0.12);
  ctx.fillStyle = "rgba(15,23,42,0.95)";
  roundRect(ctx, b.x, b.y, b.w, barH, 14);
  ctx.fill();
  ctx.fillRect(b.x, b.y + barH - 12, b.w, 12);
  ctx.fillStyle = "#64748b";
  for (let i = 0; i < 3; i++) {
    ctx.beginPath();
    ctx.arc(b.x + 14 + i * 10, b.y + barH * 0.55, 2.5, 0, Math.PI * 2);
    ctx.fill();
  }

  const navH = Math.min(34, b.h * 0.2);
  const navY = b.y + barH;
  ctx.strokeStyle = "rgba(51,65,85,0.85)";
  ctx.beginPath();
  ctx.moveTo(b.x + 8, navY + navH);
  ctx.lineTo(b.x + b.w - 8, navY + navH);
  ctx.stroke();

  ctx.fillStyle = "#e2e8f0";
  ctx.font = `700 ${Math.max(9, Math.min(12, b.w * 0.04))}px system-ui,sans-serif`;
  ctx.textAlign = mode === "novel" ? "center" : "left";
  ctx.textBaseline = "middle";
  if (mode === "novel") {
    ctx.fillText("∿ Store", b.x + b.w / 2, navY + navH * 0.48);
  } else {
    ctx.fillText("Shop", b.x + 52, navY + navH * 0.48);
    ctx.fillStyle = "rgba(148,163,184,0.75)";
    ctx.font = `600 ${Math.max(8, b.w * 0.032)}px system-ui,sans-serif`;
    ctx.fillText("Browse", b.x + 92, navY + navH * 0.48);
  }

  const contentY = navY + navH + 6;
  const contentH = b.h - barH - navH - 12;
  ctx.fillStyle = "rgba(15,23,42,0.55)";
  roundRect(ctx, b.x + 8, contentY, b.w - 16, contentH, 10);
  ctx.fill();
  for (let row = 0; row < 3; row++) {
    ctx.fillStyle = "rgba(51,65,85,0.55)";
    roundRect(ctx, b.x + 14, contentY + 10 + row * 22, b.w - 28, 14, 4);
    ctx.fill();
  }

  if (layout.menu) {
    const m = layout.menu;
    ctx.fillStyle = "rgba(148,163,184,0.35)";
    roundRect(ctx, m.x, m.y, m.w, m.h, 7);
    ctx.fill();
    ctx.strokeStyle = flashId === "menu" ? "#fca5a5" : "rgba(148,163,184,0.6)";
    ctx.lineWidth = flashId === "menu" ? 2 : 1.2;
    roundRect(ctx, m.x, m.y, m.w, m.h, 7);
    ctx.stroke();
    ctx.fillStyle = "#cbd5e1";
    ctx.fillRect(m.x + m.w * 0.22, m.y + m.h * 0.32, m.w * 0.56, m.h * 0.1);
    ctx.fillRect(m.x + m.w * 0.22, m.y + m.h * 0.5, m.w * 0.56, m.h * 0.1);
  }

  if (layout.decoy) {
    const d = layout.decoy;
    drawCartIcon(ctx, d, flashId === "decoy" ? "bad" : "none");
    ctx.fillStyle = "#fecaca";
    ctx.font = `600 ${Math.max(7, d.w * 0.28)}px system-ui,sans-serif`;
    ctx.textAlign = "center";
    ctx.fillText("Cart?", d.cx, d.y - 4);
  }

  const cartHl = flashId === "cart" ? "ok" : "none";
  drawCartIcon(ctx, layout.cart, layout.mode === "familiar" && flashId === "cart" ? "ok" : cartHl);

  ctx.restore();
}

function drawPointer(ctx: CanvasRenderingContext2D, x: number, y: number) {
  ctx.save();
  ctx.translate(x, y);
  ctx.fillStyle = "#f8fafc";
  ctx.strokeStyle = "#312e81";
  ctx.lineWidth = 1.3;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(0, 14);
  ctx.lineTo(4, 11);
  ctx.lineTo(7, 17);
  ctx.lineTo(9, 16);
  ctx.lineTo(6, 10);
  ctx.lineTo(10, 9);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.restore();
}

function publishData(
  canvas: HTMLCanvasElement,
  mode: JlChromeMode,
  phase: "idle" | "searching" | "found",
  layout: SceneLayout | null,
  step: number,
  missteps: number,
  inFlight: boolean,
  ww: number
) {
  canvas.dataset.dtJlMode = mode;
  canvas.dataset.dtJlPhase = phase;
  canvas.dataset.dtJlStep = String(step);
  canvas.dataset.dtJlMissteps = String(missteps);
  canvas.dataset.dtJlInFlight = inFlight ? "1" : "0";
  if (layout) {
    canvas.dataset.dtJlStepsNeeded = String(layout.stepsNeeded);
    const hits: HitRect[] = [layout.cart];
    if (layout.decoy) hits.push(layout.decoy);
    if (layout.menu) hits.push(layout.menu);
    const pad = canvasHitPad(ww);
    canvas.dataset.dtHits = JSON.stringify(
      hits.map((h) => ({
        id: h.id,
        x: Math.round(h.x - pad),
        y: Math.round(h.y - pad),
        w: Math.round(h.w + pad * 2),
        h: Math.round(h.h + pad * 2),
      }))
    );
  }
}

export default function JakobsLawDemo() {
  const reduced = useReducedMotion();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const packRef = useRef<ArtPack | null>(null);
  const layoutRef = useRef<SceneLayout | null>(null);
  const statusElRef = useRef<HTMLParagraphElement>(null);
  const sim = useRef({
    mode: "novel" as JlChromeMode,
    phase: "idle" as "idle" | "searching" | "found",
    step: 0,
    missteps: 0,
    inFlight: false,
    cursor: { x: 0, y: 0 },
    flashId: null as string | null,
    flashT: 0,
    segT: 0,
    segDur: 0.5,
    path: [] as HitRect[],
    pathIdx: 0,
  });
  const [mode, setMode] = useState<JlChromeMode>("novel");
  const [phase, setPhase] = useState<"idle" | "searching" | "found">("idle");
  const [artReady, setArtReady] = useState(false);
  const [canvasCursor, setCanvasCursor] = useState("default");

  useEffect(() => {
    loadArtPack(SLUG).then((pack) => {
      packRef.current = pack;
      setArtReady(pack.ready);
    });
  }, []);

  const syncStatus = useCallback(
    (m: JlChromeMode, ph: "idle" | "searching" | "found", step: number, mis: number, inflight: boolean) => {
      const text = deriveJlStatus(m, ph, layoutRef.current, step, mis, inflight);
      if (statusElRef.current) statusElRef.current.textContent = text;
    },
    []
  );

  const buildPath = useCallback((layout: SceneLayout): HitRect[] => {
    if (layout.mode === "familiar") return [layout.cart];
    const path: HitRect[] = [];
    if (layout.decoy) path.push(layout.decoy);
    if (layout.menu) path.push(layout.menu);
    path.push(layout.cart);
    return path;
  }, []);

  const resetTrial = useCallback(
    (nextMode?: JlChromeMode) => {
      const m = nextMode ?? sim.current.mode;
      sim.current.mode = m;
      sim.current.phase = "idle";
      sim.current.step = 0;
      sim.current.missteps = 0;
      sim.current.inFlight = false;
      sim.current.path = [];
      sim.current.pathIdx = 0;
      sim.current.flashId = null;
      sim.current.flashT = 0;
      if (layoutRef.current) {
        sim.current.cursor = { x: layoutRef.current.charX, y: layoutRef.current.charFloor - 80 };
      }
      setPhase("idle");
      syncStatus(m, "idle", 0, 0, false);
    },
    [syncStatus]
  );

  const beginSearch = useCallback(() => {
    const layout = layoutRef.current;
    if (!layout || sim.current.inFlight) return;
    sim.current.phase = "searching";
    sim.current.step = 0;
    sim.current.missteps = 0;
    sim.current.path = buildPath(layout);
    sim.current.pathIdx = 0;
    sim.current.inFlight = true;
    sim.current.segT = 0;
    sim.current.segDur = reduced ? 0.01 : layout.mode === "familiar" ? 0.55 : 0.45;
    sim.current.flashId = null;
    setPhase("searching");
    syncStatus(sim.current.mode, "searching", 0, 0, true);
  }, [buildPath, reduced, syncStatus]);

  const finishFound = useCallback(() => {
    const layout = layoutRef.current;
    sim.current.phase = "found";
    sim.current.inFlight = false;
    if (layout) {
      sim.current.cursor = { x: layout.cart.cx, y: layout.cart.cy };
    }
    sim.current.flashId = "cart";
    setPhase("found");
    syncStatus(sim.current.mode, "found", sim.current.step, sim.current.missteps, false);
  }, [syncStatus]);

  const onModeChange = useCallback(
    (m: JlChromeMode) => {
      setMode(m);
      resetTrial(m);
    },
    [resetTrial]
  );

  const paint = useCallback(() => {
    const c = canvasRef.current;
    const pack = packRef.current;
    if (!c || !pack?.ready) return;
    const ctx = c.getContext("2d");
    if (!ctx) return;
    const dpr = getCanvasDpr();
    const ww = c.width / dpr;
    const hh = c.height / dpr;
    const layout = layoutScene(ww, hh, sim.current.mode);
    layoutRef.current = layout;
    if (sim.current.phase === "idle" && !sim.current.inFlight) {
      sim.current.cursor = {
        x: layout.charX + layout.charScale * 36,
        y: layout.charFloor - layout.charScale * 210,
      };
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, ww, hh);
    drawBackdrop(ctx, pack, ww, hh);
    drawBrowser(ctx, layout, sim.current.flashId);
    const pose = poseFor(sim.current.phase, sim.current.missteps, sim.current.step, layout.stepsNeeded);
    const spr = assetByFile(pack, pose);
    let stageUnion: SpriteBounds | null = null;
    if (spr) {
      drawSprite(ctx, spr.img, spr.meta, layout.charX, layout.charFloor, layout.charScale);
      stageUnion = spriteBounds(spr.img, spr.meta, layout.charX, layout.charFloor, layout.charScale);
    }
    drawPointer(ctx, sim.current.cursor.x, sim.current.cursor.y);
    if (sim.current.flashT > 0) sim.current.flashT -= 0.04;
    if (sim.current.flashT <= 0 && sim.current.flashId && sim.current.phase === "searching") {
      sim.current.flashId = null;
    }
    publishData(
      c,
      sim.current.mode,
      sim.current.phase,
      layout,
      sim.current.step,
      sim.current.missteps,
      sim.current.inFlight,
      ww
    );
    reportStageCharacterMetrics(c, stageUnion, ww, hh);
    syncStatus(sim.current.mode, sim.current.phase, sim.current.step, sim.current.missteps, sim.current.inFlight);
  }, [syncStatus]);

  useEffect(() => {
    const c = canvasRef.current;
    if (!c || !artReady) return;
    const resize = () => {
      const dpr = getCanvasDpr();
      const rect = c.getBoundingClientRect();
      const w = Math.max(280, rect.width);
      const h = Math.max(220, rect.height);
      c.width = Math.round(w * dpr);
      c.height = Math.round(h * dpr);
      c.style.width = `${w}px`;
      c.style.height = `${h}px`;
      paint();
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(c);
    let raf = 0;
    const tick = () => {
      const s = sim.current;
      const layout = layoutRef.current;
      if (s.inFlight && layout && s.path.length > 0) {
        s.segT += reduced ? s.segDur : 1 / 60;
        const target = s.path[s.pathIdx];
        const from =
          s.pathIdx === 0
            ? { x: layout.charX + layout.charScale * 40, y: layout.charFloor - layout.charScale * 200 }
            : {
                x: s.path[s.pathIdx - 1].cx,
                y: s.path[s.pathIdx - 1].cy,
              };
        const t = Math.min(1, s.segT / s.segDur);
        const ease = 1 - (1 - t) ** 3;
        s.cursor.x = from.x + (target.cx - from.x) * ease;
        s.cursor.y = from.y + (target.cy - from.y) * ease;
        if (t >= 1) {
          s.step = s.pathIdx + 1;
          s.flashId = target.id;
          s.flashT = 1;
          if (target.id !== "cart") {
            s.missteps += 1;
            s.pathIdx += 1;
            s.segT = 0;
            s.segDur = reduced ? 0.01 : 0.45;
          } else {
            finishFound();
          }
        }
      }
      paint();
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
    };
  }, [artReady, paint, reduced, finishFound]);

  const canvasLogicalPoint = useCallback((clientX: number, clientY: number) => {
    const c = canvasRef.current;
    if (!c) return null;
    const r = c.getBoundingClientRect();
    return { x: clientX - r.left, y: clientY - r.top };
  }, []);

  const tapHitId = useCallback(
    (id: string) => {
      const layout = layoutRef.current;
      if (!layout || sim.current.inFlight || sim.current.phase === "found") return;
      if (id === "cart") {
        sim.current.step += 1;
        sim.current.flashId = "cart";
        sim.current.flashT = 1;
        sim.current.cursor = { x: layout.cart.cx, y: layout.cart.cy };
        finishFound();
        if (!reduced) {
          gsap.fromTo(".jl-canvas", { scale: 1 }, { scale: 1.012, duration: 0.12, yoyo: true, repeat: 1 });
        }
      } else if (id === "decoy" || id === "menu") {
        sim.current.step += 1;
        sim.current.missteps += 1;
        sim.current.flashId = id;
        sim.current.flashT = 1;
        sim.current.phase = "searching";
        setPhase("searching");
        syncStatus(sim.current.mode, "searching", sim.current.step, sim.current.missteps, false);
      }
    },
    [finishFound, reduced, syncStatus]
  );

  const onCanvasPointerDown = useCallback(
    (e: React.PointerEvent<HTMLCanvasElement>) => {
      const c = canvasRef.current;
      const pt = canvasLogicalPoint(e.clientX, e.clientY);
      const layout = layoutRef.current;
      if (!pt || !layout || !c) return;
      const ww = c.width / getCanvasDpr();
      const pad = canvasHitPad(ww);
      const hits: HitRect[] = [];
      if (layout.decoy) hits.push(layout.decoy);
      if (layout.menu) hits.push(layout.menu);
      hits.push(layout.cart);
      for (const h of hits) {
        if (pointInHit(pt, h, pad)) {
          e.preventDefault();
          tapHitId(h.id);
          return;
        }
      }
    },
    [canvasLogicalPoint, tapHitId]
  );

  const onCanvasPointerMove = useCallback(
    (e: React.PointerEvent<HTMLCanvasElement>) => {
      const c = canvasRef.current;
      const pt = canvasLogicalPoint(e.clientX, e.clientY);
      const layout = layoutRef.current;
      if (!pt || !layout || !c) return;
      const pad = canvasHitPad(c.width / getCanvasDpr());
      const hits = [layout.cart, layout.decoy, layout.menu].filter(Boolean) as HitRect[];
      const over = hits.some((h) => pointInHit(pt, h, pad));
      setCanvasCursor(over && !sim.current.inFlight ? "pointer" : "default");
    },
    [canvasLogicalPoint]
  );

  return (
    <div className="dt-demo-root jl">
      <div className="jl-controls" role="group" aria-label="Jakob's Law chrome comparison">
        <fieldset className="jl-modes">
          <legend className="jl-legend">Site chrome</legend>
          <label className="jl-radio">
            <input type="radio" name="jl-mode" checked={mode === "novel"} onChange={() => onModeChange("novel")} />
            Novel layout — cart hidden off-pattern
          </label>
          <label className="jl-radio">
            <input
              type="radio"
              name="jl-mode"
              checked={mode === "familiar"}
              onChange={() => onModeChange("familiar")}
            />
            Familiar layout — cart top-right like major shops
          </label>
        </fieldset>
        <div className="jl-actions">
          <button type="button" onClick={beginSearch}>
            Find cart
          </button>
          <button type="button" className="secondary" onClick={() => resetTrial()}>
            Reset
          </button>
        </div>
      </div>
      <canvas
        ref={canvasRef}
        className="jl-canvas"
        style={{ cursor: canvasCursor }}
        aria-label="Jakob's Law demo: compare finding a shopping cart when chrome breaks familiar patterns versus when it matches them. Tap drawn controls or use Find cart."
        onPointerDown={onCanvasPointerDown}
        onPointerMove={onCanvasPointerMove}
        onPointerLeave={() => setCanvasCursor("default")}
      />
      <p ref={statusElRef} className="jl-status" aria-live="polite" />
      <style>{demoChromeCss}{`
        .jl { display: flex; flex-direction: column; gap: 0.55rem; --demo-accent: #818cf8; }
        .jl-controls { padding: 0.75rem 1rem; border-radius: 14px; background: rgba(12,14,32,0.9); border: 1px solid rgba(129,140,248,0.4); display: flex; flex-direction: column; gap: 0.65rem; }
        .jl-modes { margin: 0; padding: 0; border: none; }
        .jl-legend { font-size: 0.82rem; color: #94a3b8; padding: 0 0.2rem 0.35rem; margin: 0; }
        .jl-radio { display: flex; align-items: center; gap: 0.45rem; min-height: 44px; font-size: 0.88rem; cursor: pointer; }
        .jl-actions { display: flex; flex-wrap: wrap; gap: 0.5rem; }
        .jl-actions button { flex: 1 1 auto; padding: 0.55rem 0.85rem; border-radius: 10px; border: 1px solid rgba(129,140,248,0.5); background: rgba(30,27,75,0.88); color: #eef2ff; cursor: pointer; }
        .jl-actions button.secondary { border-color: rgba(148,163,184,0.35); color: #cbd5e1; }
        .jl-status { margin: 0; font-size: 0.88rem; line-height: 1.45; color: #cbd5e1; min-height: 4.35em; max-height: 4.35em; overflow: hidden; }
        .jl-canvas { width: 100%; max-width: 100%; height: min(46vw, 400px); min-height: 280px; border-radius: 18px; border: 2px solid rgba(129,140,248,0.45); box-shadow: 0 24px 64px rgba(67,56,202,0.28); background: #0c1220; touch-action: manipulation; }
        @media (max-width: 559px) {
          .jl-controls { padding: 0.5rem 0.65rem; }
          .jl-radio { font-size: 0.82rem; }
          .jl-canvas { height: min(58vw, 268px); min-height: 220px; }
        }
      `}</style>
    </div>
  );
}