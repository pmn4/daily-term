import { useCallback, useEffect, useRef, useState } from "react";
import gsap from "gsap";
import { useReducedMotion } from "motion/react";
import { demoChromeCss } from "./demo-chrome";
import { isOgCaptureMode, markOgReady } from "../lib/og-capture";
import {
  assetByFile,
  boundsOverlap,
  defenderTorsoBounds,
  drawArtSkeleton,
  drawSprite,
  loadArtPack,
  reportHitstopSparkMetrics,
  reportStageCharacterMetrics,
  spriteBounds,
  spritePointAt,
  unionBounds,
  type ArtPack,
  type SpriteBounds,
} from "./art-pack";

const SLUG = "hitstop";
const ogCapture = isOgCaptureMode();

/** Nudge spark onto defender torso while staying at the strike contact read. */
function snapContactToTorso(fist: { x: number; y: number }, torso: SpriteBounds) {
  const pad = 3;
  let x = fist.x;
  let y = fist.y;
  if (x < torso.left) x = torso.left + pad;
  else if (x > torso.right) x = torso.right - pad;
  y = Math.max(torso.top + pad, Math.min(torso.bottom - pad, y));
  return { x, y };
}

function drawArena(
  ctx: CanvasRenderingContext2D,
  pack: ArtPack,
  ww: number,
  hh: number,
  shake: number,
  punch: number
) {
  const arena = assetByFile(pack, "bg-1-arena.webp");
  if (!arena) return;
  ctx.save();
  const sh = shake;
  ctx.translate(sh, sh * 0.6);
  const scale = Math.max(ww / arena.img.width, hh / arena.img.height) * punch;
  const dw = arena.img.width * scale;
  const dh = arena.img.height * scale;
  ctx.drawImage(arena.img, (ww - dw) / 2, hh - dh, dw, dh);
  ctx.restore();
}

/** Brief impact spark at contact — fighter-scaled, no full-lane washout. */
function sparkAt(
  ctx: CanvasRenderingContext2D,
  pack: ArtPack,
  x: number,
  y: number,
  fighterScale: number,
  intensity: number,
  reduced: boolean
): { area: number; half: number } {
  if (intensity <= 0.04) return { area: 0, half: 0 };

  const lg = assetByFile(pack, "spark-lg.webp");
  const md = assetByFile(pack, "spark-md.webp");
  const sm = assetByFile(pack, "spark-sm.webp");
  const layers = [sm, md, lg].filter(Boolean) as { img: HTMLImageElement; meta: import("./art-pack").ArtAssetMeta }[];
  const base = fighterScale * 0.38 * (0.55 + intensity * 0.45);
  let maxArea = 0;
  let maxHalf = 0;

  layers.forEach((layer, i) => {
    const s = base * (0.72 + i * 0.16);
    const w = layer.img.width * s;
    const h = layer.img.height * s;
    maxHalf = Math.max(maxHalf, w / 2, h / 2);
    maxArea = Math.max(maxArea, w * h);
    ctx.save();
    ctx.globalAlpha = Math.min(0.92, (0.42 + intensity * 0.38) * (0.85 + i * 0.08));
    drawSprite(ctx, layer.img, layer.meta, x, y, s);
    ctx.restore();
  });

  if (!reduced && intensity > 0.25) {
    ctx.save();
    ctx.fillStyle = `rgba(255,255,255,${Math.min(0.14, intensity * 0.1)})`;
    ctx.beginPath();
    ctx.arc(x, y, 10 + intensity * 14, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  return { area: maxArea, half: maxHalf };
}

/** Shared fighter scale so strike + hit poses fit inside the lane. */
function laneLayout(pack: ArtPack, ww: number, hh: number) {
  const att = assetByFile(pack, "attacker-strike.webp");
  const def = assetByFile(pack, "defender-hit.webp");
  const marginX = ww * 0.07;
  const floorY = hh * 0.82;
  const attFootX = ww * 0.41;
  const defFootX = ww * 0.59;
  if (!att || !def) return { scale: 0.42, floorY, attFootX, defFootX };

  let scale = (hh * 0.55) / Math.max(att.img.height, def.img.height);
  for (let i = 0; i < 6; i++) {
    const attB = spriteBounds(att.img, att.meta, attFootX, floorY, scale);
    const defB = spriteBounds(def.img, def.meta, defFootX, floorY, scale);
    const u = unionBounds(attB, defB);
    const wNeed = u.right - u.left;
    const hNeed = u.bottom - u.top;
    const sW = ((ww - marginX * 2) / wNeed) * scale;
    const sH = ((hh * 0.72) / hNeed) * scale;
    scale = Math.min(sW, sH, 0.78);
  }
  return { scale, floorY, attFootX, defFootX };
}

export default function HitstopDemo() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const packRef = useRef<ArtPack | null>(null);
  const layoutRef = useRef({ stacked: false });
  const [artReady, setArtReady] = useState(false);
  const [frames, setFrames] = useState(12);
  const reduced = useReducedMotion();
  const state = useRef({ phase: 0, freezeR: 0, shake: 0, spark: 0, punch: 1 });

  useEffect(() => {
    loadArtPack(SLUG).then((p) => {
      packRef.current = p;
      setArtReady(true);
    });
  }, []);

  useEffect(() => {
    if (!ogCapture || !artReady) return;
    state.current = { phase: 0.46, freezeR: 12, shake: 10, spark: 1, punch: 1.05 };
    setFrames(12);
  }, [artReady]);

  const paint = useCallback(() => {
    const c = canvasRef.current;
    const pack = packRef.current;
    if (!c) return;
    const ctx = c.getContext("2d");
    if (!ctx) return;
    const w = c.clientWidth;
    const h = c.clientHeight;
    const st = state.current;
    ctx.clearRect(0, 0, w, h);

    if (!pack?.ready) {
      drawArtSkeleton(ctx, w, h, "#fb7185");
      reportStageCharacterMetrics(c, null, w, h);
      return;
    }

    let stageUnion: SpriteBounds | null = null;
    let sparkMetrics = {
      phase: st.phase,
      sparkOpacity: 0,
      sparkAreaFrac: 0,
      laneW: w,
    };

    const lane = (ox: number, oy: number, ww: number, hh: number, label: string, stopF: number) => {
      const localShake = label.startsWith("0") ? 0 : st.shake;
      const punch = label.startsWith("0") ? 1 : st.punch;
      ctx.save();
      ctx.translate(ox, oy);
      ctx.beginPath();
      ctx.rect(0, 0, ww, hh);
      ctx.clip();
      drawArena(ctx, pack, ww, hh, localShake, punch);

      const hit = st.phase > 0.4 && st.phase < 0.52;
      const frozen = stopF > 0 && st.freezeR > 0;
      const p = frozen ? 0.46 : reduced ? 0.46 : st.phase;

      const layout = laneLayout(pack, ww, hh);
      const attFootX = layout.attFootX;
      const defFootX = layout.defFootX;
      const floorY = layout.floorY;
      const fighterScale = layout.scale;

      let attFile = "attacker-idle.webp";
      let attLean = 0;
      let attSquashY = 1;
      if (p < 0.22) attFile = "attacker-idle.webp";
      else if (p < 0.4) {
        attFile = "attacker-windup.webp";
        const t = (p - 0.22) / 0.18;
        attLean = -0.1 * t;
        attSquashY = 1 - 0.07 * t;
      } else {
        attFile = "attacker-strike.webp";
      }

      const defFile = hit || frozen ? "defender-hit.webp" : "defender-idle.webp";

      const att = assetByFile(pack, attFile);
      const def = assetByFile(pack, defFile);
      let laneReport: SpriteBounds | null = null;
      if (att) {
        ctx.save();
        ctx.translate(attFootX, floorY);
        ctx.rotate(attLean);
        drawSprite(ctx, att.img, att.meta, 0, 0, fighterScale, { squashY: attSquashY });
        ctx.restore();
        laneReport = spriteBounds(att.img, att.meta, attFootX, floorY, fighterScale, { squashY: attSquashY });
      }
      if (def) {
        drawSprite(ctx, def.img, def.meta, defFootX, floorY, fighterScale);
        const defB = spriteBounds(def.img, def.meta, defFootX, floorY, fighterScale);
        if (laneReport) {
          const attH = laneReport.bottom - laneReport.top;
          const defH = defB.bottom - defB.top;
          if (defH > attH) laneReport = defB;
        } else laneReport = defB;
      }

      if (laneReport) {
        const global = {
          ...laneReport,
          left: laneReport.left + ox,
          right: laneReport.right + ox,
          top: laneReport.top + oy,
          bottom: laneReport.bottom + oy,
        };
        if (!stageUnion) stageUnion = global;
        else {
          const hA = stageUnion.bottom - stageUnion.top;
          const hB = global.bottom - global.top;
          if (hB > hA) stageUnion = global;
        }
      }

      const strikeAtt = assetByFile(pack, "attacker-strike.webp");
      const defHitAsset = assetByFile(pack, "defender-hit.webp");
      let torsoForContact: SpriteBounds | undefined;
      if (defHitAsset && (hit || frozen)) {
        const defB = spriteBounds(defHitAsset.img, defHitAsset.meta, defFootX, floorY, fighterScale);
        torsoForContact = defenderTorsoBounds(defB);
      }

      let contactX = (attFootX + defFootX) / 2;
      let contactY = floorY - hh * 0.22;
      if (strikeAtt?.meta.fistTip) {
        const fist = spritePointAt(strikeAtt.img, strikeAtt.meta, attFootX, floorY, fighterScale, strikeAtt.meta.fistTip, {
          squashY: attSquashY,
          rotation: attLean,
        });
        contactX = fist.x;
        contactY = fist.y;
        if (torsoForContact) {
          const snapped = snapContactToTorso(fist, torsoForContact);
          contactX = snapped.x;
          contactY = snapped.y;
        }
      }

      const inContact = hit || (frozen && stopF > 0);
      const sparkIntensity = st.spark;
      const showSpark =
        !label.startsWith("0") &&
        sparkIntensity > 0.05 &&
        (inContact || sparkIntensity > 0.14);
      if (showSpark) {
        const sparkFx = sparkAt(ctx, pack, contactX, contactY, fighterScale, sparkIntensity, reduced);
        if (!label.startsWith("0")) {
          const torso = torsoForContact;
          sparkMetrics = {
            phase: st.phase,
            sparkOpacity: Math.max(sparkMetrics.sparkOpacity, sparkIntensity),
            sparkAreaFrac: Math.max(sparkMetrics.sparkAreaFrac, sparkFx.area / (ww * hh)),
            fistX: contactX,
            fistY: contactY,
            sparkCx: contactX,
            sparkCy: contactY,
            sparkHalf: sparkFx.half,
            torso,
            laneW: ww,
          };
        }
      }

      ctx.fillStyle = "rgba(0,0,0,0.45)";
      ctx.fillRect(8, 8, 110, 28);
      ctx.fillStyle = "#fda4af";
      ctx.font = "bold 12px ui-monospace, monospace";
      ctx.fillText(label, 16, 27);
      ctx.restore();
    };

    const stacked = layoutRef.current.stacked;
    const gap = 10;
    if (!reduced) {
      if (stacked) {
        const laneH = (h - gap) / 2;
        lane(0, 0, w, laneH, "0 FRAMES", 0);
        ctx.fillStyle = "#fb7185";
        ctx.font = "bold 12px system-ui, sans-serif";
        ctx.textAlign = "center";
        ctx.fillText("VS", w / 2, laneH + gap / 2 + 4);
        ctx.textAlign = "left";
        lane(0, laneH + gap, w, laneH, `${frames} FRAMES`, frames);
      } else {
        const half = (w - gap) / 2;
        lane(0, 0, half, h, "0 FRAMES", 0);
        ctx.fillStyle = "#1a0610";
        ctx.fillRect(half, 0, gap, h);
        ctx.fillStyle = "#fb7185";
        ctx.font = "bold 11px system-ui, sans-serif";
        ctx.textAlign = "center";
        ctx.fillText("VS", half + gap / 2, h / 2 + 4);
        ctx.textAlign = "left";
        lane(half + gap, 0, half, h, `${frames} FRAMES`, frames);
      }
    } else {
      lane(0, 0, w, h, `${frames} FRAMES (static)`, frames);
    }

    reportStageCharacterMetrics(c, stageUnion, w, h);
    reportHitstopSparkMetrics(c, sparkMetrics);
    if (ogCapture && pack?.ready && st.spark > 0.9) markOgReady(c);
  }, [frames, reduced]);

  useEffect(() => {
    const c = canvasRef.current;
    if (!c) return;
    const ctx = c.getContext("2d");
    if (!ctx) return;
    const dpr = Math.min(devicePixelRatio || 1, 2);
    const resize = () => {
      const r = c.getBoundingClientRect();
      if (r.width < 2) return;
      layoutRef.current.stacked = r.width < 560;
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
      const st = state.current;
      const prev = st.phase;
      if (!reduced && !ogCapture) {
        st.phase += 0.0075;
        if (st.phase > 1) {
          st.phase = 0;
          st.spark = 0;
        }
        const inHitWindow = st.phase > 0.4 && st.phase < 0.56;
        if (prev < 0.41 && st.phase >= 0.41 && frames > 0) {
          st.freezeR = frames;
          st.shake = 16;
          st.spark = 1;
          st.punch = 1.05;
          gsap.fromTo(wrapRef.current, { scale: 1 }, { scale: 1.02, duration: 0.05, yoyo: true, repeat: 1 });
        }
        if (st.freezeR > 0) st.freezeR -= 1;
        if (st.shake > 0) st.shake *= 0.86;
        if (inHitWindow || st.freezeR > 0) {
          st.spark = Math.max(st.spark, 1);
        } else if (st.spark > 0) {
          st.spark *= 0.72;
          if (st.spark < 0.04) st.spark = 0;
        }
        if (st.punch > 1) st.punch += (1 - st.punch) * 0.08;
      }
      paint();
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
    };
  }, [frames, paint, reduced, artReady]);

  return (
    <div className="dt-demo-root hs" ref={wrapRef}>
      <div className="hs-controls">
        <label className="hs-label">
          Hitstop frames: <strong>{frames}</strong>
          <input
            type="range"
            min={0}
            max={20}
            value={frames}
            onChange={(e) => setFrames(+e.target.value)}
            aria-label="Hitstop frame count"
          />
        </label>
        <p className="hs-tip">Live A/B: top/left lane never freezes; bottom/right holds contact.</p>
      </div>
      <canvas ref={canvasRef} className="hs-canvas" aria-label="Hitstop comparison demo" />
      <style>{demoChromeCss}{`
        .hs { display: flex; flex-direction: column; gap: 0.55rem; --demo-accent: #f43f5e; }
        .hs-controls { padding: 0.7rem 1rem; border-radius: 14px; background: rgba(0,0,0,0.5); border: 1px solid rgba(251,113,133,0.35); }
        .hs-label { display: block; font-size: 0.9rem; }
        .hs-tip { margin: 0.4rem 0 0; font-size: 0.82rem; opacity: 0.8; }
        .hs-canvas { width: 100%; max-width: 100%; height: min(46vw, 400px); min-height: 280px; border-radius: 20px; border: 3px solid rgba(244,63,94,0.45); box-shadow: 0 28px 80px rgba(190,24,93,0.35); }
        @media (max-width: 559px) {
          .hs-canvas { height: min(92vw, 520px); min-height: 360px; }
        }
      `}</style>
    </div>
  );
}