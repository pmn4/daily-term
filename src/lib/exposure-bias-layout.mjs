/** Pure layout for exposure-bias demo — shared by the island and layout regression tests. */

const FEED_LABEL_H = 13;
const HUD_H = 26;
const HUD_BOTTOM_PAD = 8;
/** Gap between card shelf bottom and robot ink (mobile band). */
const ROBOT_BELOW_GAP = 8;
/** Typical robot sprite height/width for conservative ink estimates. */
const ROBOT_ASPECT = 1.35;
/** Minimum robot ink height as a fraction of canvas height (layout + regression gate). */
export const ROBOT_MIN_H_FRAC = 0.28;
/** Target audience sprite ink height as a fraction of canvas height. */
export const AUDIENCE_MIN_H_FRAC = 0.15;

function rectsOverlap(a, b, pad = 0) {
  return (
    a.x + a.w + pad > b.x &&
    b.x + b.w + pad > a.x &&
    a.y + a.h + pad > b.y &&
    b.y + b.h + pad > a.y
  );
}

/** @param {number} w @param {number} h */
export function layoutScene(w, h) {
  const margin = Math.max(8, w * 0.03);
  const tabH = Math.max(44, Math.min(50, h * 0.11));
  const tabY = margin;
  const tabGap = 6;
  const tabW = Math.max(76, (w - margin * 2 - tabGap) / 2);
  const panelTop = tabY + tabH + 8;
  const panelBottom = h - margin;
  const panelLeft = margin;
  const panelW = w - margin * 2;
  const robotBelow = w < 520;
  const narrow = w < 400;
  const audienceBand = panelW * (narrow ? 0.21 : 0.19);
  const audienceZoneLeft = panelLeft + panelW - audienceBand;
  const audienceZoneW = audienceBand;
  const robotColumnW = robotBelow ? 0 : Math.max(88, Math.min(130, panelW * 0.17));
  const stageLeft = robotBelow ? panelLeft + 4 : panelLeft + robotColumnW + 10;
  const stageW = Math.max(72, audienceZoneLeft - stageLeft - 8);
  const btnH = Math.max(44, Math.min(48, h * 0.1));
  const btnGap = 5;
  const btnW = Math.max(58, (panelW - btnGap * 3) / 4);
  const btnRowTop = panelTop + 6;
  const hudTop = panelBottom - HUD_BOTTOM_PAD - HUD_H;
  const stageInnerH = hudTop - btnRowTop - btnH - 12;
  const feedLabelY = btnRowTop + btnH + 8;
  const audienceLabelY = feedLabelY;
  const cardRowTop = feedLabelY + FEED_LABEL_H + 4;
  const cardGap = narrow ? 3 : 5;
  const cardW = Math.max(24, (stageW - cardGap * 5) / 6);
  const cardH = Math.max(56, Math.min(88, robotBelow ? stageInnerH * 0.36 : stageInnerH * 0.48));
  const cardRowBottom = cardRowTop + cardH;
  let robotBandTop = cardRowBottom + 12;
  let floorY;
  let charX;
  if (robotBelow) {
    const minRobotBand = h * 0.305;
    if (hudTop - robotBandTop < minRobotBand) {
      robotBandTop = Math.max(cardRowBottom + 6, hudTop - minRobotBand - 2);
    }
    floorY = hudTop - 6;
    const dockW = Math.min(stageW * 0.42, w * 0.38);
    charX = stageLeft + dockW * 0.52;
  } else {
    robotBandTop = cardRowTop;
    floorY = hudTop - 6;
    charX = panelLeft + robotColumnW * 0.48;
  }
  const audienceX = audienceZoneLeft + audienceZoneW * 0.5;
  const trainBtn = { id: "train", x: panelLeft, y: btnRowTop, w: btnW, h: btnH };
  const shiftBtn = { id: "shift", x: panelLeft + btnW + btnGap, y: btnRowTop, w: btnW, h: btnH };
  const scoreBtn = { id: "score", x: panelLeft + (btnW + btnGap) * 2, y: btnRowTop, w: btnW, h: btnH };
  const resetBtn = { id: "reset", x: panelLeft + (btnW + btnGap) * 3, y: btnRowTop, w: btnW, h: btnH };
  const hits = [
    { id: "tab-logged", x: margin, y: tabY, w: tabW, h: tabH },
    { id: "tab-explore", x: margin + tabW + tabGap, y: tabY, w: tabW, h: tabH },
    trainBtn,
    shiftBtn,
    scoreBtn,
    resetBtn,
  ];
  return {
    hits,
    margin,
    tabY,
    tabH,
    tabW,
    panelTop,
    panelBottom,
    panelLeft,
    panelW,
    panelH: panelBottom - panelTop,
    robotBelow,
    robotColumnW,
    robotBandTop,
    stageLeft,
    stageW,
    audienceZoneLeft,
    audienceZoneW,
    feedLabelY,
    audienceLabelY,
    cardRowTop,
    cardRowBottom,
    cardW,
    cardH,
    cardGap,
    hudTop,
    audienceX,
    charX,
    floorY,
    trainBtn,
    shiftBtn,
    scoreBtn,
    resetBtn,
  };
}

/** @param {ReturnType<typeof layoutScene>} layout @param {number} index */
export function cardCenterX(layout, index) {
  const totalW = layout.cardW * 6 + layout.cardGap * 5;
  const start = layout.stageLeft + (layout.stageW - totalW) / 2 + layout.cardW / 2;
  return start + index * (layout.cardW + layout.cardGap);
}

/** Max robot ink height that fits in the layout band without crossing the card shelf. */
export function maxRobotInkHeight(layout) {
  if (layout.robotBelow) {
    return Math.max(24, layout.floorY - layout.cardRowBottom - ROBOT_BELOW_GAP);
  }
  return layout.floorY - layout.cardRowTop;
}

/** Estimated robot ink rect for layout gates (conservative vs painted sprite). */
export function estimateRobotRect(layout, w, h) {
  const bandMax = maxRobotInkHeight(layout);
  const desire = h * (layout.robotBelow ? 0.32 : 0.34);
  const tall = Math.min(desire, bandMax);
  const minInk = h * ROBOT_MIN_H_FRAC;
  const inkH = Math.max(minInk, Math.min(tall, bandMax));
  let top = layout.floorY - inkH;
  top = Math.max(top, layout.robotBandTop);
  if (layout.robotBelow) {
    const dockW = Math.min(layout.stageW * 0.42, w * 0.38);
    const inkW = Math.min(dockW, inkH * ROBOT_ASPECT);
    const cx = layout.charX;
    return {
      x: cx - inkW / 2,
      y: Math.max(top, layout.cardRowBottom + ROBOT_BELOW_GAP),
      w: inkW,
      h: layout.floorY - Math.max(top, layout.cardRowBottom + ROBOT_BELOW_GAP),
    };
  }
  const inkW = layout.robotColumnW - 4;
  return {
    x: layout.panelLeft + 2,
    y: Math.max(top, layout.cardRowTop),
    w: inkW,
    h: layout.floorY - Math.max(top, layout.cardRowTop),
  };
}

/** @param {ReturnType<typeof layoutScene>} layout @param {number} w */
export function layoutRegions(layout, w, h) {
  const feedLabel = {
    x: layout.stageLeft,
    y: layout.feedLabelY,
    w: Math.min(layout.stageW, w * 0.42),
    h: FEED_LABEL_H,
  };
  const audienceLabel = {
    x: layout.audienceZoneLeft,
    y: layout.audienceLabelY,
    w: layout.audienceZoneW,
    h: FEED_LABEL_H,
  };
  const cards = [];
  for (let i = 0; i < 6; i++) {
    const cx = cardCenterX(layout, i);
    cards.push({
      x: cx - layout.cardW / 2,
      y: layout.cardRowTop,
      w: layout.cardW,
      h: layout.cardH,
    });
  }
  const audienceBoxH = Math.max(layout.cardH, h * 0.32);
  const audience = {
    x: layout.audienceZoneLeft + 3,
    y: layout.cardRowTop,
    w: layout.panelLeft + layout.panelW - layout.audienceZoneLeft - 6,
    h: audienceBoxH,
  };
  const robot = estimateRobotRect(layout, w, h);
  return { feedLabel, audienceLabel, cards, audience, audienceBoxH: audience.h, robot };
}

/** Four audience sprite ink rects (2×2 grid) for overlap regression. */
export function estimateAudienceRects(layout, w, h) {
  const pad = 5;
  const zoneL = layout.audienceZoneLeft + pad;
  const zoneR = layout.panelLeft + layout.panelW - pad;
  const boxW = zoneR - zoneL;
  const boxTop = layout.cardRowTop;
  const boxH = Math.max(layout.cardH, h * 0.32);
  const cols = 2;
  const rows = 2;
  const slotW = boxW / cols;
  const footY = boxTop + boxH - pad - 3;
  const rowSpan = (boxH - pad * 2) / rows;
  const targetInkH = Math.min(h * AUDIENCE_MIN_H_FRAC, rowSpan * 0.88);
  const inkW = Math.min(targetInkH * 0.72, slotW * 0.8);
  const rects = [];
  let idx = 0;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const px = zoneL + slotW * (c + 0.5);
      const rowFoot = boxTop + pad + rowSpan * (r + 0.92);
      const fy = Math.min(footY, rowFoot);
      rects.push({
        id: `audience${idx}`,
        x: px - inkW / 2,
        y: fy - targetInkH,
        w: inkW,
        h: targetInkH,
      });
      idx += 1;
    }
  }
  return rects;
}

/** @returns {string | null} */
export function assertRobotMinHeight(w, h) {
  const layout = layoutScene(w, h);
  const robot = estimateRobotRect(layout, w, h);
  const minH = h * ROBOT_MIN_H_FRAC;
  if (robot.h + 0.5 < minH) {
    return `${w}x${h}: robot ink height ${robot.h.toFixed(1)} < ${minH.toFixed(1)} (${ROBOT_MIN_H_FRAC}×h)`;
  }
  return null;
}

/** @returns {string | null} */
export function assertAudienceNoOverlap(w, h) {
  const rects = estimateAudienceRects(layoutScene(w, h), w, h);
  for (let i = 0; i < rects.length; i++) {
    for (let j = i + 1; j < rects.length; j++) {
      if (rectsOverlap(rects[i], rects[j], 1)) {
        return `${w}x${h}: ${rects[i].id} overlaps ${rects[j].id}`;
      }
    }
  }
  return null;
}

/** @returns {string | null} */
export function assertLayoutNonOverlap(w, h) {
  const layout = layoutScene(w, h);
  const r = layoutRegions(layout, w, h);
  const parts = [
    ["robot", r.robot],
    ["feedLabel", r.feedLabel],
    ["audienceLabel", r.audienceLabel],
    ["audience", r.audience],
    ...r.cards.map((c, i) => [`card${i}`, c]),
  ];
  for (let i = 0; i < parts.length; i++) {
    for (let j = i + 1; j < parts.length; j++) {
      const [ai, a] = parts[i];
      const [bi, b] = parts[j];
      if (ai === "audienceLabel" && bi === "audience") continue;
      if (ai === "feedLabel" && bi.startsWith("card")) continue;
      if (rectsOverlap(a, b, 2)) {
        return `${w}x${h}: ${ai} overlaps ${bi}`;
      }
    }
  }
  return null;
}