/** Pure layout + payoff copy for Decision Theory demo (shared with layout tests). */

export const SCENARIOS = {
  picnic: {
    label: "Picnic plan",
    short: "Picnic",
    eventLabel: "rain",
    probLabel: "Rain odds",
    a: { name: "Outdoor feast", ifEvent: 12, ifNot: 92 },
    b: { name: "Indoor backup", ifEvent: 68, ifNot: 68 },
  },
  commute: {
    label: "Commute choice",
    short: "Commute",
    eventLabel: "gridlock",
    probLabel: "Gridlock odds",
    a: { name: "Scenic side streets", ifEvent: 22, ifNot: 88 },
    b: { name: "Highway sprint", ifEvent: 58, ifNot: 62 },
  },
  warranty: {
    label: "Appliance bet",
    short: "Warranty",
    eventLabel: "major fault",
    probLabel: "Fault odds",
    a: { name: "Extended warranty", ifEvent: 78, ifNot: 52 },
    b: { name: "Skip warranty", ifEvent: 28, ifNot: 86 },
  },
};

export const DEFAULT_PROB = { picnic: 40, commute: 40, warranty: 22 };

export function expectedUtility(p, pay) {
  const prob = Math.max(0, Math.min(1, p));
  return prob * pay.ifEvent + (1 - prob) * pay.ifNot;
}

/** @param {number} ww @param {number} hh */
export function layoutChart(ww, hh) {
  const margin = Math.max(10, ww * 0.03);
  const left = ww * (ww < 400 ? 0.4 : 0.36);
  const w = ww - left - margin;
  const top = margin;
  const h = hh - top - margin;
  const payH = h * (ww < 400 ? 0.38 : 0.32);
  const treeH = h * 0.26;
  const barH = h - payH - treeH - 8;
  const barBase = top + payH + treeH + barH - 10;
  const barMax = barH - 36;
  const gap = Math.max(12, w * 0.1);
  const barW = Math.max(ww < 400 ? 52 : 64, (w - gap - 16) * 0.38);
  const bxA = left + (w - (barW * 2 + gap)) / 2;
  const bxB = bxA + barW + gap;
  const forkX = left + w / 2;
  const forkY = top + payH + treeH * 0.42;
  const fontMd = Math.max(12, Math.min(14, ww * 0.034));
  const fontSm = Math.max(12, Math.min(13, ww * 0.03));
  const pad = 10;
  return {
    left,
    top,
    w,
    h,
    payH,
    treeH,
    barH,
    barBase,
    barMax,
    barW,
    bxA,
    bxB,
    forkX,
    forkY,
    fontMd,
    fontSm,
    pad,
    innerL: left + pad,
    innerR: left + w - pad,
    innerW: w - pad * 2,
    barTop: barBase - barMax,
  };
}

/** Short event token on narrow screens. */
export function eventShort(scenarioKey, ww) {
  const sc = SCENARIOS[scenarioKey];
  if (ww >= 400) return sc.eventLabel;
  if (scenarioKey === "warranty") return "fault";
  return sc.eventLabel;
}

/** Payoff rows (multi-line per path) for width estimates — mirrors canvas copy. */
export function payoffRows(scenarioKey, ww = 1440) {
  const sc = SCENARIOS[scenarioKey];
  const ev = eventShort(scenarioKey, ww);
  const elseLabel = ww < 360 ? "else" : "otherwise";
  return [
    { path: "A", line1: `A · ${sc.a.name}`, line2: `${ev} → ${sc.a.ifEvent}`, line3: `${elseLabel} → ${sc.a.ifNot}` },
    { path: "B", line1: `B · ${sc.b.name}`, line2: `${ev} → ${sc.b.ifEvent}`, line3: `${elseLabel} → ${sc.b.ifNot}` },
  ];
}

const CHAR_W = 0.52;

export function estimateTextWidth(text, fontPx) {
  return text.length * fontPx * CHAR_W;
}

/**
 * Node-side layout regression: payoff strings must fit inside chart inner width.
 * @returns {string | null} error message
 */
export function assertPayoffsFitInnerPanel(ww, hh, scenarioKey) {
  const chart = layoutChart(ww, hh);
  for (const row of payoffRows(scenarioKey, ww)) {
    for (const line of [row.line1, row.line2, row.line3]) {
      if (estimateTextWidth(line, chart.fontSm) > chart.innerW) {
        return `${scenarioKey} @ ${ww}x${hh}: "${line}" wider than panel (${chart.innerW.toFixed(0)}px)`;
      }
    }
  }
  return null;
}

/** Shared FX + event-pill geometry (must match DecisionTheoryDemo paint). */
export function getFxLayout(ww, hh) {
  const chart = layoutChart(ww, hh);
  const pillW = Math.min(chart.innerW, ww < 400 ? chart.w * 0.92 : chart.w * 0.78);
  const pillH = 40;
  const pill = {
    l: chart.forkX - pillW / 2,
    r: chart.forkX + pillW / 2,
    t: chart.forkY - 30,
    b: chart.forkY - 30 + pillH,
  };
  const scaleR = chart.treeH * 0.21;
  const forkR = chart.treeH * 0.25;
  const scale = {
    cx: pill.l - scaleR - 8,
    cy: chart.forkY - 6,
    r: scaleR,
  };
  const fork = {
    cx: pill.r + forkR + 8,
    cy: chart.forkY,
    r: forkR,
  };
  return { chart, pill, scale, fork };
}

function circleBox({ cx, cy, r }) {
  return { l: cx - r, r: cx + r, t: cy - r, b: cy + r };
}

function rectsOverlap(a, b) {
  return a.l < b.r && a.r > b.l && a.t < b.b && a.b > b.t;
}

export function assertFxClearOfLabel(ww, hh) {
  const fx = estimateFxRects(ww, hh);
  if (rectsOverlap(fx.labelPill, fx.scale)) return `scale overlaps label @ ${ww}`;
  if (rectsOverlap(fx.labelPill, fx.fork)) return `fork overlaps label @ ${ww}`;
  return null;
}

/** Coins sit in the bar band (right side), not in payoff rows. */
export function estimateCoinsRect(ww, hh) {
  const chart = layoutChart(ww, hh);
  const coinR = chart.treeH * 0.16;
  const cx = chart.left + chart.w - coinR - 6;
  const cy = chart.barBase - chart.barMax * 0.35;
  return { l: cx - coinR, r: cx + coinR, t: cy - coinR, b: cy + coinR };
}

export function assertCoinsClearOfPayoffs(ww, hh, scenarioKey) {
  const chart = layoutChart(ww, hh);
  const coins = estimateCoinsRect(ww, hh);
  const lineH = chart.fontSm * 1.38;
  const payBottom = chart.top + 8 + chart.fontMd + lineH * 7;
  const payBox = { l: chart.innerL, r: chart.innerR, t: chart.top, b: payBottom };
  if (rectsOverlap(payBox, coins)) return `${scenarioKey} coins overlap payoff band @ ${ww}`;
  return null;
}

/** Fork label pill must sit between FX sprites (scale left, fork right). */
export function assertForkFxPlacement(ww, hh) {
  const { pill, scale, fork } = getFxLayout(ww, hh);
  const scaleBox = circleBox(scale);
  const forkBox = circleBox(fork);
  if (rectsOverlap(pill, scaleBox)) return `scale overlaps event pill @ ${ww}`;
  if (rectsOverlap(pill, forkBox)) return `fork overlaps event pill @ ${ww}`;
  if (rectsOverlap(scaleBox, forkBox)) return `scale overlaps fork @ ${ww}`;
  return null;
}

export function assertBackdropCoversWidth(ww, hh, imgW = 1920, imgH = 1080) {
  const scale = Math.max(ww / imgW, hh / imgH);
  let dw = imgW * scale;
  let dh = imgH * scale;
  let dx = (ww - dw) / 2;
  let dy = hh - dh;
  if (dx > 0) dx = 0;
  if (dy > 0) dy = 0;
  if (dx + dw < ww) dx = ww - dw;
  if (dy + dh < hh) dy = hh - dh;
  if (dx > 0 || dx + dw < ww - 0.5) return `backdrop gap horizontal @ ${ww}`;
  return null;
}

export function assertDecisionTheoryLayout(ww, hh, scenarioKey) {
  return (
    assertPayoffsFitInnerPanel(ww, hh, scenarioKey) ||
    assertCoinsClearOfPayoffs(ww, hh, scenarioKey) ||
    assertForkFxPlacement(ww, hh) ||
    assertBackdropCoversWidth(ww, hh)
  );
}