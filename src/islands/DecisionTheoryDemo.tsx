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
  type ArtPack,
  type SpriteBounds,
} from "./art-pack";

const SLUG = "decision-theory";

export type DtScenario = "picnic" | "commute" | "warranty";

type Payoffs = { name: string; ifEvent: number; ifNot: number };

const SCENARIOS: Record<
  DtScenario,
  { label: string; eventLabel: string; probLabel: string; a: Payoffs; b: Payoffs }
> = {
  picnic: {
    label: "Picnic plan",
    eventLabel: "rain",
    probLabel: "Rain odds",
    a: { name: "Outdoor feast", ifEvent: 12, ifNot: 92 },
    b: { name: "Indoor backup", ifEvent: 68, ifNot: 68 },
  },
  commute: {
    label: "Commute choice",
    eventLabel: "gridlock",
    probLabel: "Gridlock odds",
    a: { name: "Scenic side streets", ifEvent: 22, ifNot: 88 },
    b: { name: "Highway sprint", ifEvent: 58, ifNot: 62 },
  },
  warranty: {
    label: "Appliance bet",
    eventLabel: "major fault",
    probLabel: "Fault odds",
    a: { name: "Extended warranty", ifEvent: 78, ifNot: 52 },
    b: { name: "Skip warranty", ifEvent: 28, ifNot: 86 },
  },
};

export function expectedUtility(p: number, pay: Payoffs): number {
  const prob = Math.max(0, Math.min(1, p));
  return prob * pay.ifEvent + (1 - prob) * pay.ifNot;
}

export function deriveDecisionTheoryStatus(
  scenario: DtScenario,
  probPct: number,
  evA: number,
  evB: number,
  choice: "none" | "a" | "b",
  inFlight: boolean,
  lastEvent: string
): string {
  const sc = SCENARIOS[scenario];
  const p = Math.round(probPct);
  const evAS = Math.round(evA);
  const evBS = Math.round(evB);
  const leader = evA >= evB ? "A" : "B";
  const head = `${sc.label} · P(${sc.eventLabel}) ${p}% · EV A ${evAS} B ${evBS} · path ${leader} leads`;
  if (inFlight) return `${head} · weighing…`;
  if (choice === "none") return `${head}. Slide odds or pick A/B.`;
  const picked = choice === "a" ? "A" : "B";
  const wise = (choice === "a" && evA >= evB) || (choice === "b" && evB >= evA);
  const tail = lastEvent ? ` · ${lastEvent}` : "";
  if (wise) return `${head} · chose ${picked} (matches EV)${tail}`;
  return `${head} · chose ${picked} (below EV leader)${tail}`;
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

function poseFor(choice: "none" | "a" | "b", evA: number, evB: number, inFlight: boolean): string {
  if (inFlight) return "person-thinking.webp";
  if (choice === "none") return "person-comparing.webp";
  const wise = (choice === "a" && evA >= evB) || (choice === "b" && evB >= evA);
  if (wise) return choice === "a" ? "person-pick-left.webp" : "person-pick-right.webp";
  return choice === "a" ? "person-regret.webp" : "person-regret.webp";
}

type SceneLayout = {
  charX: number;
  charFloor: number;
  charScale: number;
  chartLeft: number;
  chartW: number;
  chartTop: number;
  chartH: number;
};

const SPRITE_H = 395;
const SPRITE_W = 208;

function layoutScene(ww: number, hh: number): SceneLayout {
  const margin = Math.max(10, ww * 0.035);
  const charZone = ww < 400 ? ww * 0.34 : ww * 0.3;
  const chartLeft = margin + charZone + 8;
  const chartW = ww - chartLeft - margin;
  const chartTop = margin + 6;
  const chartH = hh - chartTop - margin - 8;
  const charFloor = hh * 0.9;
  const charX = margin + charZone * 0.46;
  const targetH = hh * (ww < 400 ? 0.44 : 0.5);
  const byHeight = targetH / SPRITE_H;
  const byWidth = (charZone - margin * 0.4) / SPRITE_W;
  const charScale = Math.max(0.32, Math.min(byHeight, byWidth, ww < 400 ? 0.82 : 1.02));
  return { charX, charFloor, charScale, chartLeft, chartW, chartTop, chartH };
}

function drawBackdrop(ctx: CanvasRenderingContext2D, pack: ArtPack, ww: number, hh: number) {
  const bg = assetByFile(pack, "bg-1-study.webp");
  if (!bg) return;
  const scale = Math.max(ww / bg.img.width, hh / bg.img.height) * 1.05;
  const dw = bg.img.width * scale;
  const dh = bg.img.height * scale;
  ctx.drawImage(bg.img, (ww - dw) / 2, hh - dh, dw, dh);
}

export default function DecisionTheoryDemo() {
  const reduced = useReducedMotion() ?? false;
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const statusElRef = useRef<HTMLParagraphElement>(null);
  const packRef = useRef<ArtPack | null>(null);
  const pickTimerRef = useRef<ReturnType<typeof window.setTimeout> | null>(null);
  const simGenRef = useRef(0);

  const [scenario, setScenario] = useState<DtScenario>("picnic");
  const [probPct, setProbPct] = useState(40);
  const [choice, setChoice] = useState<"none" | "a" | "b">("none");
  const [inFlight, setInFlight] = useState(false);
  const [lastEvent, setLastEvent] = useState("");
  const [artReady, setArtReady] = useState(false);

  const sim = useRef({
    scenario: "picnic" as DtScenario,
    probPct: 40,
    choice: "none" as "none" | "a" | "b",
    inFlight: false,
    lastEvent: "",
    forkPulse: 0,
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
      if (nextScenario) {
        s.scenario = nextScenario;
        s.probPct = nextScenario === "warranty" ? 22 : 40;
      }
      s.choice = "none";
      s.inFlight = false;
      s.lastEvent = nextScenario ? "scenario reset — compare paths" : "cleared pick — odds still live";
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
    const layout = layoutScene(ww, hh);

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, ww, hh);
    drawBackdrop(ctx, pack, ww, hh);

    const pose = poseFor(s.choice, aEv, bEv, s.inFlight);
    const sprite = assetByFile(pack, pose);
    let bounds: SpriteBounds | null = null;
    if (sprite) {
      drawSprite(ctx, sprite.img, sprite.meta, layout.charX, layout.charFloor, layout.charScale);
      bounds = spriteBounds(sprite.img, sprite.meta, layout.charX, layout.charFloor, layout.charScale);
      reportStageCharacterMetrics(c, bounds, ww, hh);
    } else {
      reportStageCharacterMetrics(c, null, ww, hh);
    }

    const { chartLeft, chartW, chartTop, chartH } = layout;
    roundRect(ctx, chartLeft - 6, chartTop - 4, chartW + 12, chartH + 8, 12);
    ctx.fillStyle = "rgba(15,23,42,0.9)";
    ctx.fill();
    ctx.strokeStyle = "rgba(45,212,191,0.4)";
    ctx.lineWidth = 1.5;
    ctx.stroke();

    const barMaxH = chartH * 0.32;
    const barW = Math.min(44, chartW * 0.18);
    const gap = chartW * 0.08;
    const bxA = chartLeft + chartW * 0.22;
    const bxB = chartLeft + chartW * 0.22 + barW + gap;
    const barBase = chartTop + chartH * 0.72;

    ctx.font = `700 ${ww < 400 ? 9 : 10}px system-ui,sans-serif`;
    ctx.textAlign = "center";
    ctx.fillStyle = "#99f6e4";
    ctx.fillText("Expected value", chartLeft + chartW / 2, chartTop + 14);

    const drawBar = (x: number, label: string, ev: number, accent: string, highlight: boolean) => {
      const h = (ev / 100) * barMaxH;
      ctx.fillStyle = "rgba(51,65,85,0.85)";
      roundRect(ctx, x, barBase - barMaxH, barW, barMaxH, 6);
      ctx.fill();
      ctx.fillStyle = accent;
      roundRect(ctx, x, barBase - h, barW, h, 6);
      ctx.fill();
      if (highlight) {
        ctx.strokeStyle = "#fef08a";
        ctx.lineWidth = 2;
        roundRect(ctx, x - 2, barBase - h - 2, barW + 4, h + 4, 8);
        ctx.stroke();
      }
      ctx.fillStyle = "#e2e8f0";
      ctx.fillText(label, x + barW / 2, barBase + 14);
      ctx.fillStyle = "#cbd5e1";
      ctx.font = `600 ${ww < 400 ? 8 : 9}px system-ui,sans-serif`;
      ctx.fillText(String(Math.round(ev)), x + barW / 2, barBase - h - 6);
      ctx.font = `700 ${ww < 400 ? 9 : 10}px system-ui,sans-serif`;
    };

    const leadA = aEv >= bEv;
    drawBar(bxA, "Path A", aEv, "#2dd4bf", leadA && s.choice === "none");
    drawBar(bxB, "Path B", bEv, "#fbbf24", !leadA && s.choice === "none");

    ctx.textAlign = "left";
    ctx.fillStyle = "#94a3b8";
    ctx.font = `600 ${ww < 400 ? 7.5 : 8.5}px system-ui,sans-serif`;
    const rowY = chartTop + chartH * 0.28;
    ctx.fillText(sc.a.name, chartLeft + 8, rowY);
    ctx.fillText(`if ${sc.eventLabel}: ${sc.a.ifEvent} · else: ${sc.a.ifNot}`, chartLeft + 8, rowY + 12);
    ctx.fillText(sc.b.name, chartLeft + 8, rowY + 30);
    ctx.fillText(`if ${sc.eventLabel}: ${sc.b.ifEvent} · else: ${sc.b.ifNot}`, chartLeft + 8, rowY + 42);

    if (s.forkPulse > 0.05) {
      const fx = assetByFile(pack, "fx-fork.webp");
      if (fx) {
        const scFx = (chartH * 0.2) / fx.img.height;
        ctx.save();
        ctx.globalAlpha = Math.min(1, s.forkPulse);
        drawSprite(ctx, fx.img, fx.meta, chartLeft + chartW * 0.78, chartTop + chartH * 0.38, scFx);
        ctx.restore();
      }
    }

    const coins = assetByFile(pack, "fx-coins.webp");
    if (coins && s.choice === "none") {
      const scC = (chartH * 0.16) / coins.img.height;
      drawSprite(ctx, coins.img, coins.meta, chartLeft + chartW * 0.82, chartTop + chartH * 0.12, scC);
    }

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
      if (s.forkPulse > 0) {
        s.forkPulse = Math.max(0, s.forkPulse - dt * 1.1);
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
  }, [artReady, paint, syncStatus]);

  const commitPick = useCallback(
    (which: "a" | "b") => {
      const s = sim.current;
      if (s.inFlight) return;
      clearPickTimer();
      const burstGen = simGenRef.current;
      s.inFlight = true;
      s.forkPulse = 1;
      syncStatus();
      syncDom();
      pickTimerRef.current = window.setTimeout(
        () => {
          pickTimerRef.current = null;
          if (burstGen !== simGenRef.current) return;
          s.choice = which;
          s.inFlight = false;
          const sc = SCENARIOS[s.scenario];
          const prob = s.probPct / 100;
          const a = expectedUtility(prob, sc.a);
          const b = expectedUtility(prob, sc.b);
          const wise = (which === "a" && a >= b) || (which === "b" && b >= a);
          s.lastEvent = wise ? "picked the higher EV path" : "picked against the EV leader";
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
    if (s.choice !== "none") {
      s.lastEvent = "odds shifted — EV bars updated";
    }
    syncStatus();
    syncDom();
  };

  return (
    <div className="dt-demo-root dt-theory">
      <fieldset className="dt-theory-scenes">
        <legend className="dt-theory-legend">Scenario</legend>
        {(Object.keys(SCENARIOS) as DtScenario[]).map((key) => (
          <label key={key} className="dt-theory-radio">
            <input
              type="radio"
              name="dt-scenario"
              checked={scenario === key}
              onChange={() => onScenario(key)}
            />
            {SCENARIOS[key].label}
          </label>
        ))}
      </fieldset>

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
        aria-label="Decision theory demo: compare expected value of two paths as odds change."
      />
      <p ref={statusElRef} className="dt-theory-status" aria-live="polite" />
      <style>{`${demoChromeCss}
        .dt-theory { display: flex; flex-direction: column; gap: 0.55rem; --demo-accent: #5eead4; }
        .dt-theory-scenes { margin: 0; padding: 0.65rem 0.75rem; border-radius: 14px; background: rgba(8,28,36,0.92); border: 1px solid rgba(45,212,191,0.35); min-height: 8.5rem; }
        .dt-theory-legend { font-size: 0.82rem; color: #2dd4bf; padding: 0 0.2rem 0.35rem; }
        .dt-theory-radio { display: flex; align-items: center; gap: 0.45rem; min-height: 44px; font-size: 0.86rem; cursor: pointer; color: #ccfbf1; }
        .dt-theory-controls { display: flex; flex-wrap: wrap; gap: 0.65rem; align-items: center; justify-content: space-between; min-height: 6.35rem; }
        .dt-theory-prob { flex: 1 1 12rem; display: flex; flex-wrap: wrap; align-items: center; gap: 0.45rem; font-size: 0.85rem; color: #99f6e4; min-height: 3.25rem; }
        .dt-theory-prob-label { flex: 1 1 100%; min-height: 1.25em; }
        .dt-theory-prob input[type="range"] { flex: 1 1 8rem; min-width: 6rem; }
        .dt-theory-actions { display: flex; flex-wrap: wrap; gap: 0.5rem; align-items: center; }
        .dt-theory-actions button { padding: 0.55rem 0.85rem; border-radius: 10px; border: 1px solid rgba(45,212,191,0.5); background: rgba(15,118,110,0.88); color: #f0fdfa; cursor: pointer; }
        .dt-theory-actions button.secondary { border-color: rgba(148,163,184,0.35); color: #cbd5e1; background: rgba(15,23,42,0.88); }
        .dt-theory-status { margin: 0; font-size: 0.88rem; line-height: 1.45; color: #a7f3d0; min-height: 4.35em; max-height: 4.35em; overflow: hidden; word-break: break-word; }
        .dt-theory-canvas { width: 100%; max-width: 100%; height: min(46vw, 400px); min-height: 280px; border-radius: 18px; border: 2px solid rgba(45,212,191,0.45); box-shadow: 0 24px 64px rgba(6,78,59,0.28); background: #042f2e; touch-action: manipulation; }
        @media (min-width: 520px) {
          .dt-theory-scenes { min-height: 5.5rem; }
          .dt-theory-controls { min-height: 3.25rem; }
          .dt-theory-prob { min-height: 0; }
        }
        @media (max-width: 359px) {
          .dt-theory-scenes { min-height: 9.6rem; }
          .dt-theory-controls { min-height: 6.75rem; }
        }
        @media (max-width: 559px) {
          .dt-theory-scenes { padding: 0.45rem 0.6rem; }
          .dt-theory-radio { font-size: 0.78rem; }
          .dt-theory-controls { align-items: flex-start; }
          .dt-theory-canvas { height: min(54vw, 248px); min-height: 200px; }
        }
      `}</style>
    </div>
  );
}