/** Pure layout + payoff copy for Decision Theory demo (shared with layout tests + paint). */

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

export const FX_ASSETS = {
  scale: { w: 343, h: 320, ax: 171, ay: 160 },
  coins: { w: 225, h: 280, ax: 112, ay: 140 },
  fork: { w: 296, h: 246, ax: 148, ay: 123 },
};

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
  const payH = h * (ww < 400 ? 0.35 : 0.32);
  const treeH = h * (ww < 520 ? 0.3 : 0.26);
  const barH = h - payH - treeH - 8;
  const barBase = top + payH + treeH + barH - 10;
  const barMax = barH - 36;
  const gap = Math.max(12, w * 0.1);
  const barW = Math.max(ww < 400 ? 52 : 64, (w - gap - 16) * 0.38);
  const bxA = left + (w - (barW * 2 + gap)) / 2;
  const bxB = bxA + barW + gap;
  const forkX = left + w / 2;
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
    fontMd,
    fontSm,
    pad,
    innerL: left + pad,
    innerR: left + w - pad,
    innerW: w - pad * 2,
    barTop: barBase - barMax,
    panelL: left - 6,
    panelT: top - 4,
    panelR: left + w + 6,
    panelB: top + h + 4,
  };
}

export function eventShort(scenarioKey, ww) {
  const sc = SCENARIOS[scenarioKey];
  if (ww >= 400) return sc.eventLabel;
  if (scenarioKey === "warranty") return "fault";
  return sc.eventLabel;
}

const CHAR_W = 0.56;

export function estimateTextWidth(text, fontPx) {
  return text.length * fontPx * CHAR_W;
}

/** Anchor-based sprite AABB (same math as art-pack spriteBounds, no flip). */
export function spriteAabb(meta, cx, cy, scale) {
  const w = meta.w * scale;
  const h = meta.h * scale;
  return {
    l: cx - meta.ax * scale,
    r: cx - meta.ax * scale + w,
    t: cy - meta.ay * scale,
    b: cy - meta.ay * scale + h,
  };
}

function rectsOverlap(a, b) {
  return a.l < b.r && a.r > b.l && a.t < b.b && a.b > b.t;
}

function insidePanel(rect, chart, slack = 2) {
  return (
    rect.l >= chart.panelL - slack &&
    rect.r <= chart.panelR + slack &&
    rect.t >= chart.panelT - slack &&
    rect.b <= chart.panelB + slack
  );
}

function insideCanvas(rect, ww, slack = 1) {
  return rect.l >= -slack && rect.r <= ww + slack;
}

/**
 * Coherent scene layout: vertical tree stack (scale → pill → branch hub), coins in payoff band.
 * @param {number} ww
 * @param {number} hh
 * @param {string} scenarioKey
 * @param {number} probPct
 * @param {{ forkPulse?: number }} opts
 */
export function layoutScene(ww, hh, scenarioKey, probPct = 40, opts = {}) {
  const chart = layoutChart(ww, hh);
  const sc = SCENARIOS[scenarioKey];
  const mobile = ww < 520;
  const treeTop = chart.top + chart.payH + 4;
  const treeBottom = chart.barTop - 10;
  const forkPulse = opts.forkPulse ?? 0;

  const showScaleSlot = ww >= 480;
  const picking = forkPulse > 0.05;
  const showScaleSprite = showScaleSlot && !picking;
  let scaleS = showScaleSlot ? Math.min((chart.innerW * 0.22) / FX_ASSETS.scale.w, 0.26) : 0;
  const scaleCx = chart.forkX;
  let scaleCy = treeTop;
  let scaleBox = null;

  const pPct = Math.round(probPct);
  const oPct = 100 - pPct;
  const oddsLine = mobile
    ? `${pPct}% event · ${oPct}% else`
    : `${pPct}% if ${sc.eventLabel} · ${oPct}% otherwise`;
  const pillPadX = 12;
  const pillLineH = chart.fontSm * 1.2;
  const pillW = Math.min(
    chart.innerW,
    Math.max(
      estimateTextWidth(sc.eventLabel, chart.fontSm) + pillPadX * 2,
      estimateTextWidth(oddsLine, Math.max(12, chart.fontSm - 1)) + pillPadX * 2
    )
  );
  const pillH = pillLineH * 2 + 12;

  /** @type {{ l:number, r:number, t:number, b:number, w:number, h:number, oddsLine:string, eventLabel:string }} */
  let pill = { l: 0, r: 0, t: 0, b: 0, w: pillW, h: pillH, oddsLine, eventLabel: sc.eventLabel };

  for (let attempt = 0; attempt < 12; attempt++) {
    if (showScaleSprite && scaleS > 0) {
      scaleCy = treeTop + FX_ASSETS.scale.ay * scaleS + 2;
      scaleBox = spriteAabb(FX_ASSETS.scale, scaleCx, scaleCy, scaleS);
    } else {
      scaleBox = null;
    }
    const scaleSlotBottom =
      showScaleSlot && scaleS > 0
        ? treeTop + scaleS * FX_ASSETS.scale.h + 2
        : treeTop;
    const pillTop = showScaleSlot ? scaleSlotBottom + 6 : treeTop + 2;
    pill = {
      l: chart.forkX - pillW / 2,
      r: chart.forkX + pillW / 2,
      t: pillTop,
      b: pillTop + pillH,
      w: pillW,
      h: pillH,
      oddsLine,
      eventLabel: sc.eventLabel,
    };
    const branchStopTest = chart.barTop - chart.fontSm - 8;
    const branchStartTest = pill.b + chart.fontMd + 6;
    if (pill.b <= treeBottom - 10 && branchStopTest - branchStartTest >= 10) break;
    if (scaleS > 0.1) scaleS *= 0.88;
    else {
      scaleS = 0;
      scaleBox = null;
    }
  }

  let forkS = 0;
  const forkCx = chart.forkX;
  let forkCy = 0;
  let forkBox = null;
  if (picking && showScaleSlot && scaleS > 0) {
    forkS = Math.min((chart.innerW * 0.22) / FX_ASSETS.fork.w, 0.26);
    forkCy = treeTop + FX_ASSETS.fork.ay * forkS + 2;
    forkBox = spriteAabb(FX_ASSETS.fork, forkCx, forkCy, forkS);
  }

  const evHeadingY = pill.b + chart.fontSm + 2;
  const branchStartY = pill.b + chart.fontMd + 6;
  const evValueY = chart.barTop - 8;
  const branchStopY = chart.barTop - chart.fontSm - 8;
  let branchHubY = Math.min(branchStartY + (mobile ? 10 : 12), branchStopY - 4);
  if (branchHubY <= branchStartY) branchHubY = branchStartY + 4;

  const showCoins = ww >= 520;
  const coinsS = showCoins ? Math.min(36 / FX_ASSETS.coins.w, 0.18) : 0;
  const coinsCx = chart.innerR - FX_ASSETS.coins.w * coinsS * 0.45;
  const coinsCy = chart.top + chart.fontMd + 14;
  const coinsBox = showCoins ? spriteAabb(FX_ASSETS.coins, coinsCx, coinsCy, coinsS) : null;

  const barCxA = chart.bxA + chart.barW / 2;
  const barCxB = chart.bxB + chart.barW / 2;

  const barABox = {
    l: chart.bxA,
    r: chart.bxA + chart.barW,
    t: chart.barTop,
    b: chart.barBase + 22,
  };
  const barBBox = {
    l: chart.bxB,
    r: chart.bxB + chart.barW,
    t: chart.barTop,
    b: chart.barBase + 22,
  };

  return {
    chart,
    sc,
    mobile,
    scale: { cx: scaleCx, cy: scaleCy, s: scaleS, box: showScaleSprite ? scaleBox : null, show: showScaleSprite },
    pill,
    fork: { cx: forkCx, cy: forkCy, s: forkS, box: forkBox },
    coins: { cx: coinsCx, cy: coinsCy, s: coinsS, box: coinsBox, show: showCoins },
    evHeadingY,
    evValueY,
    branchStartY,
    branchHubY,
    branchStopY,
    barCxA,
    barCxB,
    barABox,
    barBBox,
    payoffRows: payoffRows(scenarioKey, ww),
  };
}

export function payoffRows(scenarioKey, ww = 1440) {
  const sc = SCENARIOS[scenarioKey];
  const ev = eventShort(scenarioKey, ww);
  const elseLabel = ww < 360 ? "else" : "otherwise";
  return [
    {
      path: "A",
      title: `A · ${sc.a.name}`,
      valEvent: `${ev} → ${sc.a.ifEvent}`,
      valElse: `${elseLabel} → ${sc.a.ifNot}`,
    },
    {
      path: "B",
      title: `B · ${sc.b.name}`,
      valEvent: `${ev} → ${sc.b.ifEvent}`,
      valElse: `${elseLabel} → ${sc.b.ifNot}`,
    },
  ];
}

/**
 * @returns {string | null}
 */
export function assertDecisionTheoryLayout(ww, hh, scenarioKey, opts = {}) {
  const scene = layoutScene(ww, hh, scenarioKey, opts.probPct ?? DEFAULT_PROB[scenarioKey], opts);
  const { chart, scale, pill, fork, coins, barABox, barBBox, payoffRows: rows } = scene;

  for (const row of rows) {
    if (estimateTextWidth(row.valEvent, chart.fontSm) > chart.innerW) {
      return `payoff value line too wide @ ${ww}: ${row.valEvent}`;
    }
    if (estimateTextWidth(row.valElse, chart.fontSm) > chart.innerW) {
      return `payoff else line too wide @ ${ww}: ${row.valElse}`;
    }
    if (row.valEvent.includes("…") || row.valElse.includes("…")) {
      return `payoff values truncated @ ${ww}`;
    }
  }

  const sprites = [];
  if (scale.box) sprites.push({ id: "scale", ...scale.box });
  if (fork.box) sprites.push({ id: "fork", ...fork.box });
  if (coins.box) sprites.push({ id: "coins", ...coins.box });

  for (const s of sprites) {
    if (!insidePanel(s, chart)) return `${s.id} outside chart panel @ ${ww}`;
    if (!insideCanvas(s, ww)) return `${s.id} outside canvas @ ${ww}`;
  }

  if (coins.box && (rectsOverlap(coins.box, barABox) || rectsOverlap(coins.box, barBBox))) {
    return `coins overlap bars @ ${ww}`;
  }

  if (scale.box && rectsOverlap(scale.box, pill)) return `scale overlaps pill @ ${ww}`;
  if (fork.box && rectsOverlap(fork.box, pill)) return `fork overlaps pill @ ${ww}`;
  if (fork.box && scale.box && rectsOverlap(fork.box, scale.box)) return `fork overlaps scale @ ${ww}`;

  const treeBottom = chart.barTop - 10;
  if (pill.b > treeBottom - 4) {
    return `event pill extends into bar zone @ ${ww}`;
  }
  if (scene.branchHubY < pill.b + 4) {
    return `branch hub overlaps pill @ ${ww}`;
  }
  if (scene.branchStartY < pill.b + 2) {
    return `branches start inside pill @ ${ww}`;
  }
  if (scene.branchHubY <= scene.branchStartY) {
    return `branch hub above branch start @ ${ww}`;
  }
  if (scene.branchStopY <= scene.branchHubY) {
    return `branch stop above hub @ ${ww}`;
  }
  if (fork.box && rectsOverlap(fork.box, { l: chart.innerL, r: chart.innerR, t: scene.branchStartY, b: scene.branchStopY })) {
    return `fork overlaps branch corridor @ ${ww}`;
  }

  return assertBackdropCoversWidth(ww, hh);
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

/** @deprecated use layoutScene */
export function getFxLayout(ww, hh) {
  return layoutScene(ww, hh, "picnic");
}