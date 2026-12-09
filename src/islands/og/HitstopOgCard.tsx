import { useEffect, useRef } from "react";
import {
  assetByFile,
  defenderTorsoBounds,
  drawSprite,
  loadArtPack,
  spriteBounds,
  spritePointAt,
  unionBounds,
  type ArtPack,
  type SpriteBounds,
} from "../art-pack";
import { finishOgCardCanvas, OG_SCENE_HEIGHT, OG_SCENE_WIDTH, type OgSubjectBounds } from "../../lib/og-card";

const SLUG = "hitstop";

function snapContactToTorso(fist: { x: number; y: number }, torso: SpriteBounds) {
  const pad = 3;
  let x = fist.x;
  let y = fist.y;
  if (x < torso.left) x = torso.left + pad;
  else if (x > torso.right) x = torso.right - pad;
  y = Math.max(torso.top + pad, Math.min(torso.bottom - pad, y));
  return { x, y };
}

function drawArena(ctx: CanvasRenderingContext2D, pack: ArtPack, ww: number, hh: number) {
  const arena = assetByFile(pack, "bg-1-arena.webp");
  if (!arena) return;
  const scale = Math.max(ww / arena.img.width, hh / arena.img.height) * 1.02;
  const dw = arena.img.width * scale;
  const dh = arena.img.height * scale;
  ctx.drawImage(arena.img, (ww - dw) / 2, hh - dh, dw, dh);
}

function laneLayout(pack: ArtPack, ww: number, hh: number) {
  const att = assetByFile(pack, "attacker-strike.webp");
  const def = assetByFile(pack, "defender-hit.webp");
  if (!att || !def) return { scale: 0.5, floorY: hh * 0.82, attFootX: ww * 0.28, defFootX: ww * 0.68 };

  let scale = (hh * 0.78) / Math.max(att.img.height, def.img.height);
  const marginX = ww * 0.06;
  for (let i = 0; i < 6; i++) {
    const attB = spriteBounds(att.img, att.meta, ww * 0.3, hh * 0.84, scale);
    const defB = spriteBounds(def.img, def.meta, ww * 0.7, hh * 0.84, scale);
    const u = unionBounds(attB, defB);
    const wNeed = u.right - u.left;
    scale = Math.min(scale, ((ww - marginX * 2) / wNeed) * scale, 0.92);
  }
  const floorY = hh * 0.86;
  return { scale, floorY, attFootX: ww * 0.26, defFootX: ww * 0.7 };
}

function sparkAt(ctx: CanvasRenderingContext2D, pack: ArtPack, x: number, y: number, fighterScale: number) {
  const layers = ["spark-sm.webp", "spark-md.webp", "spark-lg.webp"]
    .map((f) => assetByFile(pack, f))
    .filter(Boolean) as { img: HTMLImageElement; meta: import("../art-pack").ArtAssetMeta }[];
  const base = fighterScale * 0.42;
  layers.forEach((layer, i) => {
    const s = base * (0.75 + i * 0.18);
    ctx.save();
    ctx.globalAlpha = 0.5 + i * 0.12;
    drawSprite(ctx, layer.img, layer.meta, x, y, s);
    ctx.restore();
  });
  ctx.fillStyle = "rgba(255,255,255,0.16)";
  ctx.beginPath();
  ctx.arc(x, y, 14 + fighterScale * 8, 0, Math.PI * 2);
  ctx.fill();
}

export default function HitstopOgCard() {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const c = canvasRef.current;
    if (!c) return;
    const ctx = c.getContext("2d");
    if (!ctx) return;
    let cancelled = false;

    const paint = (pack: ArtPack) => {
      const w = OG_SCENE_WIDTH;
      const h = OG_SCENE_HEIGHT;
      const dpr = Math.min(devicePixelRatio || 1, 2);
      c.width = Math.round(w * dpr);
      c.height = Math.round(h * dpr);
      c.style.width = `${w}px`;
      c.style.height = `${h}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);

      drawArena(ctx, pack, w, h);
      const layout = laneLayout(pack, w, h);
      const attLean = -0.08;
      const attSquashY = 0.93;

      const att = assetByFile(pack, "attacker-strike.webp");
      const def = assetByFile(pack, "defender-hit.webp");
      let stageUnion: SpriteBounds | null = null;

      if (att) {
        ctx.save();
        ctx.translate(layout.attFootX, layout.floorY);
        ctx.rotate(attLean);
        drawSprite(ctx, att.img, att.meta, 0, 0, layout.scale, { squashY: attSquashY });
        ctx.restore();
        stageUnion = spriteBounds(att.img, att.meta, layout.attFootX, layout.floorY, layout.scale, { squashY: attSquashY });
      }
      if (def) {
        drawSprite(ctx, def.img, def.meta, layout.defFootX, layout.floorY, layout.scale);
        const defB = spriteBounds(def.img, def.meta, layout.defFootX, layout.floorY, layout.scale);
        stageUnion = stageUnion ? unionBounds(stageUnion, defB) : defB;
      }

      const defHitAsset = def;
      let contactX = (layout.attFootX + layout.defFootX) / 2;
      let contactY = layout.floorY - h * 0.18;
      const strikeAtt = att;
      if (strikeAtt?.meta.fistTip && defHitAsset) {
        const fist = spritePointAt(strikeAtt.img, strikeAtt.meta, layout.attFootX, layout.floorY, layout.scale, strikeAtt.meta.fistTip, {
          squashY: attSquashY,
          rotation: attLean,
        });
        const torso = defenderTorsoBounds(spriteBounds(defHitAsset.img, defHitAsset.meta, layout.defFootX, layout.floorY, layout.scale));
        const snapped = snapContactToTorso(fist, torso);
        contactX = snapped.x;
        contactY = snapped.y;
      }

      sparkAt(ctx, pack, contactX, contactY, layout.scale);

      const subject: OgSubjectBounds | null = stageUnion
        ? { left: stageUnion.left, top: stageUnion.top, right: stageUnion.right, bottom: stageUnion.bottom }
        : null;

      finishOgCardCanvas(c, subject, w, h);
    };

    loadArtPack(SLUG).then((pack) => {
      if (!cancelled && pack.ready) paint(pack);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  return <canvas ref={canvasRef} className="og-card-canvas" width={OG_SCENE_WIDTH} height={OG_SCENE_HEIGHT} aria-hidden="true" />;
}