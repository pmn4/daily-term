import { useCallback, useEffect, useRef, useState } from "react";
import { useReducedMotion } from "motion/react";
import { demoChromeCss } from "./demo-chrome";
import { getCanvasDpr } from "../lib/canvas-dpr";
import {
  SCENARIOS,
  DEFAULT_PROB,
  expectedUtility,
  layoutChart,
  eventShort,
  assertDecisionTheoryLayout,
  getFxLayout,
} from "../lib/decision-theory-layout.mjs";
import {
  assetByFile,
  drawSprite,
  loadArtPack,
  reportStageCharacterMetrics,
  spriteBounds,
  type ArtPack,
  type SpriteBounds,
} from "./art-pack";

const SLUG = "decision-theory";

export type DtScenario = keyof typeof SCENARIOS;
export { expectedUtility };

export function deriveDecisionTheoryStatus(
  scenario: DtScenario,
  probPct: number,
  evA: number,
  evB: number,
  choice: "none" | "a" | "b",
  inFlight: boolean,
  _lastEvent: string
): string {
  const sc = SCENARIOS[scenario];
  const p = Math.round(probPct);
  const evAS = Math.round(evA);
  const evBS = Math.round(evB);
  const tie = evAS === evBS;
  const leaderLine = tie
    ? `Paths A and B tie at expected value ${evAS}.`
    : evA > evB
      ? `Path A scores ${evAS}; path B scores ${evBS} — A is stronger on paper.`
      : `Path B scores ${evBS}; path A scores ${evAS} — B is stronger on paper.`;
  const head = `${sc.label}: ${p}% chance of ${sc.eventLabel}. ${leaderLine}`;
  if (inFlight) return `${head} Thinking it through…`;
  if (choice === "none") return `${head} Move the slider or choose a path.`;
  const picked = choice === "a" ? "A" : "B";
  const wise = tie || (choice === "a" && evA >= evB) || (choice === "b" && evB >= evA);
  if (wise && !tie) return `${head} You chose path ${picked} — that lines up with the stronger expected value.`;
  if (tie) return `${head} You chose path ${picked} while the paths were tied.`;
  return `${head} You chose path ${picked} — expected value favored the other path.`;
}

function strokeRoundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, rr);
}

function fillRoundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
  fill: string | CanvasGradient
) {
  strokeRoundRect(ctx, x, y, w, h, r);
  ctx.fillStyle = fill;
  ctx.fill();
}

function poseFor(choice: "none" | "a" | "b", evA: number, evB: number, inFlight: boolean): string {
  if (inFlight) return "person-thinking.webp";
  if (choice === "none") return "person-comparing.webp";
  const tie = Math.round(evA) === Math.round(evB);
  const wise =
    tie || (choice === "a" && evA >= evB) || (choice === "b" && evB >= evA);
  if (wise) return choice === "a" ? "person-pick-left.webp" : "person-pick-right.webp";
  return "person-regret.webp";
}

type ChartLayout = ReturnType<typeof layoutChart>;
type CharLayout = { x: number; floor: number; scale: number };

const SPRITE_H = 395;
const SPRITE_W = 208;

function layoutChar(ww: number, hh: number, chart: ChartLayout): CharLayout {
  const margin = Math.max(8, ww * 0.03);
  const floor = hh * 0.9;
  const zoneW = chart.left - margin;
  const x = margin + zoneW * 0.5;
  const targetH = hh * (ww < 400 ? 0.5 : 0.56);
  const byH = targetH / SPRITE_H;
  const byW = (zoneW - 6) / SPRITE_W;
  const scale = Math.max(0.34, Math.min(byH, byW, ww < 400 ? 0.78 : 0.95));
  return { x, floor, scale };
}

function drawBackdrop(ctx: CanvasRenderingContext2D, pack: ArtPack, ww: number, hh: number) {
  const bg = assetByFile(pack, "bg-1-study.webp");
  if (!bg) return;
  const scale = Math.max(ww / bg.img.width, hh / bg.img.height);
  const dw = bg.img.width * scale;
  const dh = bg.img.height * scale;
  let dx = (ww - dw) / 2;
  let dy = hh - dh;
  if (dx > 0) dx = 0;
  if (dy > 0) dy = 0;
  if (dx + dw < ww) dx = ww - dw;
  if (dy + dh < hh) dy = hh - dh;
  ctx.drawImage(bg.img, dx, dy, dw, dh);
}

function truncateToWidth(ctx: CanvasRenderingContext2D, text: string, maxW: number): string {
  if (ctx.measureText(text).width <= maxW) return text;
  let t = text;
  while (t.length > 2 && ctx.measureText(`${t}…`).width > maxW) t = t.slice(0, -1);
  return `${t}…`;
}

function drawPayoffPanel(
  ctx: CanvasRenderingContext2D,
  chart: ChartLayout,
  scenario: DtScenario,
  ww: number
): boolean {
  const sc = SCENARIOS[scenario];
  const ev = eventShort(scenario, ww);
  const elseWord = ww < 360 ? "else" : "otherwise";
  const maxW = chart.innerW;
  const lineH = chart.fontSm * 1.38;
  let y = chart.top + 8 + chart.fontMd;
  let layoutOk = true;

  ctx.textAlign = "left";
  ctx.fillStyle = "#e2e8f0";
  ctx.font = `700 ${chart.fontMd}px system-ui,sans-serif`;
  ctx.fillText("Payoffs (0–100)", chart.innerL, y);
  y += chart.fontMd + 8;

  const drawPath = (letter: "A" | "B", name: string, ifEv: number, ifNot: number, nameColor: string) => {
    ctx.font = `600 ${chart.fontSm}px system-ui,sans-serif`;
    ctx.fillStyle = nameColor;
    const title = truncateToWidth(ctx, `${letter} · ${name}`, maxW);
    ctx.fillText(title, chart.innerL, y);
    y += lineH;
    ctx.fillStyle = "#94a3b8";
    const row2 = truncateToWidth(ctx, `${ev} → ${ifEv}`, maxW * 0.48);
    const row3 = truncateToWidth(ctx, `${elseWord} → ${ifNot}`, maxW * 0.48);
    if (ww >= 520) {
      ctx.fillText(`${ev} → ${ifEv}`, chart.innerL, y);
      ctx.fillText(`${elseWord} → ${ifNot}`, chart.innerL + maxW * 0.52, y);
    } else {
      ctx.fillText(row2, chart.innerL, y);
      y += lineH;
      ctx.fillText(row3, chart.innerL, y);
    }
    y += lineH + 4;
  };

  drawPath("A", sc.a.name, sc.a.ifEvent, sc.a.ifNot, "#a5f3fc");
  drawPath("B", sc.b.name, sc.b.ifEvent, sc.b.ifNot, "#fde68a");
  return layoutOk;
}

function drawBranchTree(
  ctx: CanvasRenderingContext2D,
  chart: ChartLayout,
  ww: number,
  p: number,
  sc: (typeof SCENARIOS)[DtScenario],
  choice: "none" | "a" | "b",
  idleT: number,
  reduced: boolean
) {
  const { forkX, forkY, fontSm, bxA, bxB, barW, barTop } = chart;
  const barCxA = bxA + barW / 2;
  const barCxB = bxB + barW / 2;
  const junctionY = forkY + chart.treeH * 0.28;
  const pPct = Math.round(p * 100);
  const oPct = 100 - pPct;
  const dashOff = reduced ? 0 : (idleT * 24) % 16;

  const branchStroke = (active: boolean) =>
    active ? "rgba(254,240,138,0.9)" : "rgba(45,212,191,0.55)";

  ctx.save();
  ctx.setLineDash(reduced ? [] : [6, 5]);
  ctx.lineDashOffset = -dashOff;
  ctx.lineWidth = choice === "a" ? 2.5 : 2;
  ctx.strokeStyle = branchStroke(choice === "a");
  ctx.beginPath();
  ctx.moveTo(forkX, forkY);
  ctx.lineTo(barCxA, junctionY);
  ctx.lineTo(barCxA, barTop + 6);
  ctx.stroke();

  ctx.lineWidth = choice === "b" ? 2.5 : 2;
  ctx.strokeStyle = branchStroke(choice === "b");
  ctx.beginPath();
  ctx.moveTo(forkX, forkY);
  ctx.lineTo(barCxB, junctionY);
  ctx.lineTo(barCxB, barTop + 6);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.restore();

  ctx.textAlign = "center";
  ctx.font = `700 ${fontSm}px system-ui,sans-serif`;
  ctx.fillStyle = choice === "a" ? "#fef08a" : "#99f6e4";
  ctx.fillText("Path A", barCxA, junctionY + 14);
  ctx.fillStyle = choice === "b" ? "#fef08a" : "#fde68a";
  ctx.fillText("Path B", barCxB, junctionY + 14);

  const pulse = reduced ? 0 : 0.5 + 0.5 * Math.sin(idleT * 2.2);
  ctx.fillStyle = `rgba(251,191,36,${0.35 + pulse * 0.25})`;
  ctx.beginPath();
  ctx.arc(forkX, forkY + 4, 5 + pulse * 2, 0, Math.PI * 2);
  ctx.fill();

  const pillW = Math.min(chart.innerW, ww < 400 ? chart.w * 0.92 : chart.w * 0.78);
  fillRoundRect(ctx, forkX - pillW / 2, forkY - 30, pillW, 40, 8, "rgba(15,23,42,0.94)");
  ctx.strokeStyle = "rgba(45,212,191,0.55)";
  ctx.lineWidth = 1;
  strokeRoundRect(ctx, forkX - pillW / 2, forkY - 30, pillW, 40, 8);
  ctx.stroke();

  ctx.fillStyle = "#5eead4";
  ctx.font = `700 ${fontSm}px system-ui,sans-serif`;
  ctx.fillText(sc.eventLabel, forkX, forkY - 14);
  ctx.fillStyle = "#a7f3d0";
  ctx.font = `600 ${Math.max(12, fontSm - 1)}px system-ui,sans-serif`;
  let oddsLine =
    ww < 400 ? `${pPct}% event · ${oPct}% else` : `${pPct}% if ${sc.eventLabel} · ${oPct}% otherwise`;
  oddsLine = truncateToWidth(ctx, oddsLine, pillW - 10);
  ctx.fillText(oddsLine, forkX, forkY + 2);
}

export default function DecisionTheoryDemo() {
  const reduced = useReducedMotion() ?? false;
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const statusElRef = useRef<HTMLParagraphElement>(null);
  const packRef = useRef<ArtPack | null>(null);
  const pickTimerRef = useRef<ReturnType<typeof window.setTimeout> | null>(null);
  const simGenRef = useRef(0);

  const [scenario, setScenario] = useState<DtScenario>("picnic");
  const [probPct, setProbPct] = useState(DEFAULT_PROB.picnic);
  const [choice, setChoice] = useState<"none" | "a" | "b">("none");
  const [inFlight, setInFlight] = useState(false);
  const [lastEvent, setLastEvent] = useState("");
  const [artReady, setArtReady] = useState(false);

  const sim = useRef({
    scenario: "picnic" as DtScenario,
    probPct: DEFAULT_PROB.picnic,
    choice: "none" as "none" | "a" | "b",
    inFlight: false,
    lastEvent: "",
    forkPulse: 0,
    idleT: 0,
    evDispA: 50,
    evDispB: 50,
    charBob: 0,
  });

  const pay = SCENARIOS[scenario];
  const p = probPct / 100;
  const evA = expectedUtility(p, pay.a);
  const evB = expectedUtility(p, pay.b);

  const syncDom = useCallback(() => {
    const s = sim.current;
    setScenario(s.scenario);
    setProbPct(s.probPct);
    setChoice(s.choice);
    setInFlight(s.inFlight);
    setLastEvent(s.lastEvent);
  }, []);

  const publishCanvas = useCallback((canvas: HTMLCanvasElement) => {
    const s = sim.current;
    const sc = SCENARIOS[s.scenario];
    const prob = s.probPct / 100;
    const a = expectedUtility(prob, sc.a);
    const b = expectedUtility(prob, sc.b);
    canvas.dataset.dtDtScenario = s.scenario;
    canvas.dataset.dtDtProb = String(Math.round(s.probPct));
    canvas.dataset.dtDtEvA = String(Math.round(a));
    canvas.dataset.dtDtEvB = String(Math.round(b));
    canvas.dataset.dtDtChoice = s.choice;
    canvas.dataset.dtDtInFlight = s.inFlight ? "1" : "0";
    canvas.dataset.dtDtLast = s.lastEvent;
    const pose = poseFor(s.choice, a, b, s.inFlight);
    canvas.dataset.dtDtPose = pose.replace("person-", "").replace(".webp", "");
    const dpr = getCanvasDpr();
    const ww = canvas.width / dpr;
    const hh = canvas.height / dpr;
    const layoutErr = assertDecisionTheoryLayout(ww, hh, s.scenario);
    canvas.dataset.dtDtLayoutOk = layoutErr ? "0" : "1";
  }, []);

  const syncStatus = useCallback(() => {
    const s = sim.current;
    const sc = SCENARIOS[s.scenario];
    const prob = s.probPct / 100;
    const a = expectedUtility(prob, sc.a);
    const b = expectedUtility(prob, sc.b);
    const text = deriveDecisionTheoryStatus(s.scenario, s.probPct, a, b, s.choice, s.inFlight, s.lastEvent);
    if (statusElRef.current) statusElRef.current.textContent = text;
    const c = canvasRef.current;
    if (c) publishCanvas(c);
  }, [publishCanvas]);

  const clearPickTimer = useCallback(() => {
    if (pickTimerRef.current !== null) {
      window.clearTimeout(pickTimerRef.current);
      pickTimerRef.current = null;
    }
  }, []);

  const resetChoice = useCallback(
    (nextScenario?: DtScenario) => {
      clearPickTimer();
      simGenRef.current += 1;
      const s = sim.current;
      if (nextScenario) s.scenario = nextScenario;
      s.probPct = DEFAULT_PROB[s.scenario];
      s.choice = "none";
      s.inFlight = false;
      s.lastEvent = "";
      s.forkPulse = 0;
      syncStatus();
      syncDom();
    },
    [clearPickTimer, syncDom, syncStatus]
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
    const s = sim.current;
    const sc = SCENARIOS[s.scenario];
    const prob = s.probPct / 100;
    const aEv = expectedUtility(prob, sc.a);
    const bEv = expectedUtility(prob, sc.b);
    const chart = layoutChart(ww, hh);
    const char = layoutChar(ww, hh, chart);

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, ww, hh);
    drawBackdrop(ctx, pack, ww, hh);

    const bob = reduced ? 0 : Math.sin(s.idleT * 1.6) * 2;
    const pose = poseFor(s.choice, aEv, bEv, s.inFlight);
    const sprite = assetByFile(pack, pose);
    let bounds: SpriteBounds | null = null;
    if (sprite) {
      drawSprite(ctx, sprite.img, sprite.meta, char.x, char.floor + bob, char.scale);
      bounds = spriteBounds(sprite.img, sprite.meta, char.x, char.floor + bob, char.scale);
      reportStageCharacterMetrics(c, bounds, ww, hh);
    } else {
      reportStageCharacterMetrics(c, null, ww, hh);
    }

    fillRoundRect(ctx, chart.left - 6, chart.top - 4, chart.w + 12, chart.h + 8, 12, "rgba(15,23,42,0.92)");
    ctx.strokeStyle = "rgba(45,212,191,0.45)";
    ctx.lineWidth = 1.5;
    strokeRoundRect(ctx, chart.left - 6, chart.top - 4, chart.w + 12, chart.h + 8, 12);
    ctx.stroke();

    const payLayoutOk = drawPayoffPanel(ctx, chart, s.scenario, ww);

    const fxLayout = getFxLayout(ww, hh);
    drawBranchTree(ctx, chart, ww, prob, sc, s.choice, s.idleT, reduced);

    const scaleFx = assetByFile(pack, "fx-scale.webp");
    if (scaleFx) {
      const scFx = (chart.treeH * 0.42) / scaleFx.img.height;
      const sway = reduced ? 0 : Math.sin(s.idleT * 1.2) * 0.04;
      drawSprite(
        ctx,
        scaleFx.img,
        scaleFx.meta,
        fxLayout.scale.cx,
        fxLayout.scale.cy,
        scFx * (1 + sway)
      );
    }

    const drawBar = (x: number, label: string, ev: number, displayEv: number, accent: string, highlight: boolean) => {
      const h = (displayEv / 100) * chart.barMax;
      fillRoundRect(ctx, x, chart.barBase - chart.barMax, chart.barW, chart.barMax, 8, "rgba(51,65,85,0.9)");
      fillRoundRect(ctx, x, chart.barBase - h, chart.barW, Math.max(2, h), 8, accent);
      if (highlight) {
        ctx.strokeStyle = "#fef08a";
        ctx.lineWidth = 2;
        strokeRoundRect(ctx, x - 2, chart.barBase - h - 2, chart.barW + 4, Math.max(2, h) + 4, 10);
        ctx.stroke();
      }
      ctx.textAlign = "center";
      ctx.fillStyle = "#e2e8f0";
      ctx.font = `700 ${chart.fontSm}px system-ui,sans-serif`;
      ctx.fillText(label, x + chart.barW / 2, chart.barBase + 16);
      ctx.fillStyle = "#f8fafc";
      ctx.font = `600 ${chart.fontSm}px system-ui,sans-serif`;
      ctx.fillText(String(Math.round(ev)), x + chart.barW / 2, chart.barBase - h - 8);
    };

    const tie = Math.round(aEv) === Math.round(bEv);
    const leadA = !tie && aEv > bEv;
    const leadB = !tie && bEv > aEv;
    const highlightA =
      s.choice === "a" || (s.choice === "none" && (leadA || tie));
    const highlightB =
      s.choice === "b" || (s.choice === "none" && (leadB || tie));
    drawBar(chart.bxA, "Path A", aEv, s.evDispA, "#2dd4bf", highlightA);
    drawBar(chart.bxB, "Path B", bEv, s.evDispB, "#fbbf24", highlightB);

    ctx.textAlign = "center";
    ctx.fillStyle = "#99f6e4";
    ctx.font = `700 ${chart.fontMd}px system-ui,sans-serif`;
    ctx.fillText("Expected value", chart.left + chart.w / 2, chart.barBase - chart.barMax - 8);

    const coins = assetByFile(pack, "fx-coins.webp");
    if (coins) {
      const scC = (chart.treeH * 0.32) / coins.img.height;
      const spin = reduced ? 0 : s.idleT * 0.8;
      const coinX = chart.innerR - 4;
      const coinY = chart.barBase - chart.barMax * 0.38;
      ctx.save();
      ctx.globalAlpha = 0.75 + (reduced ? 0 : 0.2 * Math.sin(spin));
      drawSprite(ctx, coins.img, coins.meta, coinX, coinY, scC);
      ctx.restore();
    }

    if (s.forkPulse > 0.05) {
      const fx = assetByFile(pack, "fx-fork.webp");
      if (fx) {
        const scFx = (chart.treeH * 0.5) / fx.img.height;
        ctx.save();
        ctx.globalAlpha = Math.min(1, s.forkPulse);
        drawSprite(
          ctx,
          fx.img,
          fx.meta,
          fxLayout.fork.cx,
          fxLayout.fork.cy,
          scFx * (0.9 + s.forkPulse * 0.15)
        );
        ctx.restore();
      }
    }

    c.dataset.dtHits = "[]";
    if (!payLayoutOk) c.dataset.dtDtLayoutOk = "0";
    publishCanvas(c);
  }, [publishCanvas, reduced]);

  useEffect(() => {
    let cancelled = false;
    loadArtPack(SLUG).then((pack) => {
      if (cancelled) return;
      packRef.current = pack;
      setArtReady(pack.ready);
    });
    return () => {
      cancelled = true;
      clearPickTimer();
    };
  }, [clearPickTimer]);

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
      const h = Math.max(280, cssH > 4 ? cssH : containerW * 0.85);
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
      const sc = SCENARIOS[s.scenario];
      const prob = s.probPct / 100;
      const targetA = expectedUtility(prob, sc.a);
      const targetB = expectedUtility(prob, sc.b);
      const lerp = reduced ? 1 : Math.min(1, dt * 9);
      s.evDispA += (targetA - s.evDispA) * lerp;
      s.evDispB += (targetB - s.evDispB) * lerp;
      if (!reduced) s.idleT += dt;
      if (s.forkPulse > 0) {
        s.forkPulse = Math.max(0, s.forkPulse - dt * 1.15);
        if (s.forkPulse < 0.05) syncStatus();
      }
      paint();
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
    };
  }, [artReady, paint, reduced, syncStatus]);

  const commitPick = useCallback(
    (which: "a" | "b") => {
      const s = sim.current;
      if (s.inFlight) return;
      clearPickTimer();
      const burstGen = simGenRef.current;
      s.inFlight = true;
      s.forkPulse = 1;
      s.lastEvent = "";
      syncStatus();
      syncDom();
      pickTimerRef.current = window.setTimeout(
        () => {
          pickTimerRef.current = null;
          if (burstGen !== simGenRef.current) return;
          s.choice = which;
          s.inFlight = false;
          syncStatus();
          syncDom();
        },
        reduced ? 0 : 380
      );
    },
    [clearPickTimer, reduced, syncDom, syncStatus]
  );

  const onScenario = (next: DtScenario) => resetChoice(next);

  const onProb = (v: number) => {
    const s = sim.current;
    s.probPct = Math.round(v);
    syncStatus();
    syncDom();
  };

  return (
    <div className="dt-demo-root dt-theory">
      <div className="dt-theory-scenes" role="group" aria-label="Scenario">
        {(Object.keys(SCENARIOS) as DtScenario[]).map((key) => (
          <button
            key={key}
            type="button"
            className={scenario === key ? "dt-scene active" : "dt-scene"}
            aria-pressed={scenario === key}
            onClick={() => onScenario(key)}
          >
            {SCENARIOS[key].short}
          </button>
        ))}
      </div>

      <div className="dt-theory-controls">
        <label className="dt-theory-prob">
          <span className="dt-theory-prob-label">{pay.probLabel}</span>
          <input
            type="range"
            min={5}
            max={95}
            value={probPct}
            aria-valuemin={5}
            aria-valuemax={95}
            aria-valuenow={probPct}
            onChange={(e) => onProb(Number(e.target.value))}
          />
          <strong>{probPct}%</strong>
        </label>
        <div className="dt-theory-actions">
          <button type="button" onClick={() => commitPick("a")}>
            Pick path A
          </button>
          <button type="button" onClick={() => commitPick("b")}>
            Pick path B
          </button>
          <button type="button" className="secondary" onClick={() => resetChoice()}>
            Reset
          </button>
        </div>
      </div>

      <canvas
        ref={canvasRef}
        className="dt-theory-canvas"
        aria-label="Decision theory demo: branch outcomes, animate expected value, compare paths."
      />
      <p ref={statusElRef} className="dt-theory-status" aria-live="polite" />
      <style>{`${demoChromeCss}
        .dt-theory { display: flex; flex-direction: column; gap: 0.45rem; --demo-accent: #5eead4; }
        .dt-theory-scenes { display: flex; flex-wrap: wrap; gap: 0.4rem; margin: 0; padding: 0.45rem 0.55rem; border-radius: 14px; background: rgba(8,28,36,0.92); border: 1px solid rgba(45,212,191,0.35); min-height: 3.1rem; align-items: center; }
        .dt-scene { min-height: 44px; min-width: 5.5rem; padding: 0.45rem 0.75rem; border-radius: 10px; border: 1px solid rgba(45,212,191,0.4); background: rgba(15,23,42,0.88); color: #ccfbf1; font-size: 0.86rem; cursor: pointer; }
        .dt-scene.active { background: rgba(15,118,110,0.9); border-color: #5eead4; color: #f0fdfa; }
        .dt-theory-controls { display: flex; flex-wrap: wrap; gap: 0.55rem; align-items: center; justify-content: space-between; min-height: 3.25rem; }
        .dt-theory-prob { flex: 1 1 12rem; display: flex; flex-wrap: wrap; align-items: center; gap: 0.45rem; font-size: 0.85rem; color: #99f6e4; }
        .dt-theory-prob-label { flex: 1 1 100%; }
        .dt-theory-prob input[type="range"] { flex: 1 1 8rem; min-width: 6rem; min-height: 44px; }
        .dt-theory-actions { display: flex; flex-wrap: wrap; gap: 0.5rem; align-items: center; }
        .dt-theory-actions button { padding: 0.55rem 0.85rem; min-height: 44px; border-radius: 10px; border: 1px solid rgba(45,212,191,0.5); background: rgba(15,118,110,0.88); color: #f0fdfa; cursor: pointer; }
        .dt-theory-actions button.secondary { border-color: rgba(148,163,184,0.35); color: #cbd5e1; background: rgba(15,23,42,0.88); }
        .dt-theory-status { margin: 0; font-size: 0.88rem; line-height: 1.45; color: #a7f3d0; min-height: calc(4 * 1.45em); overflow: visible; }
        .dt-theory-canvas { width: 100%; max-width: 100%; height: min(88vw, 420px); min-height: 360px; border-radius: 18px; border: 2px solid rgba(45,212,191,0.45); box-shadow: 0 24px 64px rgba(6,78,59,0.28); background: #042f2e; touch-action: manipulation; }
        @media (max-width: 559px) {
          .dt-theory-scenes { padding: 0.35rem 0.45rem; }
          .dt-scene { font-size: 0.8rem; min-width: 4.8rem; }
          .dt-theory-canvas { height: 380px; min-height: 360px; max-height: 400px; }
          /* Reserve worst-case scenario status height so picnic ↔ commute does not shift layout. */
          .dt-theory-status { min-height: 7.35em; }
        }
      `}</style>
    </div>
  );
}