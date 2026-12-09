import { useEffect, useRef } from "react";
import {
  assetByFile,
  drawSprite,
  loadArtPack,
  spriteBounds,
  spritePointAt,
  unionBounds,
  type ArtPack,
  type SpriteBounds,
} from "../art-pack";
import { finishOgCardCanvas, OG_SCENE_HEIGHT, OG_SCENE_WIDTH, unionOgBounds, type OgSubjectBounds } from "../../lib/og-card";

const SLUG = "hitstop";

function drawArena(ctx: CanvasRenderingContext2D, pack: ArtPack, ww: number, hh: number) {
  const arena = assetByFile(pack, "bg-1-arena.webp");
  if (!arena) return;
  const scale = Math.max(ww / arena.img.width, hh / arena.img.height) * 1.08;
  const dw = arena.img.width * scale;
  const dh = arena.img.height * scale;
  ctx.drawImage(arena.img, (ww - dw) / 2, hh - dh + 24, dw, dh);
}

function laneLayout(pack: ArtPack, ww: number, hh: number) {
  const att = assetByFile(pack, "attacker-strike.webp");
  const def = assetByFile(pack, "defender-hit.webp");
  if (!att || !def) return { scale: 0.55, floorY: hh * 0.9, attFootX: ww * 0.46, defFootX: ww * 0.66, shiftX: 0 };

  let scale = (hh * 0.88) / Math.max(att.img.height, def.img.height);
  let attFootX = ww * 0.42;
  let defFootX = ww * 0.6;
  const floorY = hh * 0.9;
  const pad = 18;
  let shiftX = 0;
  for (let i = 0; i < 12; i++) {
    const attB = spriteBounds(att.img, att.meta, attFootX + shiftX, floorY, scale, { squashY: 0.93 });
    const defB = spriteBounds(def.img, def.meta, defFootX + shiftX, floorY, scale);
    const u = unionBounds(attB, defB);
    const wNeed = u.right - u.left;
    const hNeed = u.bottom - u.top;
    const next = Math.min(scale * ((ww - pad * 2) / wNeed), scale * ((hh - pad) / hNeed), 1.05);
    if (Math.abs(next - scale) < 0.002) break;
    scale = next;
  }
  const attB = spriteBounds(att.img, att.meta, attFootX, floorY, scale, { squashY: 0.93 });
  const defB = spriteBounds(def.img, def.meta, defFootX, floorY, scale);
  const u = unionBounds(attB, defB);
  if (u.left < pad) shiftX += pad - u.left;
  if (u.right > ww - pad) shiftX -= u.right - (ww - pad);
  attFootX += shiftX;
  defFootX += shiftX;
  return { scale, floorY, attFootX, defFootX, shiftX };
}

function sparkAt(ctx: CanvasRenderingContext2D, pack: ArtPack, x: number, y: number, fighterScale: number) {
  const layers = ["spark-sm.webp", "spark-md.webp", "spark-lg.webp"]
    .map((f) => assetByFile(pack, f))
    .filter(Boolean) as { img: HTMLImageElement; meta: import("../art-pack").ArtAssetMeta }[];
  const base = fighterScale * 0.58;
  layers.forEach((layer, i) => {
    const s = base * (0.85 + i * 0.2);
    ctx.save();
    ctx.globalAlpha = 0.62 + i * 0.1;
    drawSprite(ctx, layer.img, layer.meta, x, y, s);
    ctx.restore();
  });
  ctx.fillStyle = "rgba(255,255,255,0.22)";
  ctx.beginPath();
  ctx.arc(x, y, 18 + fighterScale * 10, 0, Math.PI * 2);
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
      const attLean = -0.1;
      const attSquashY = 0.92;

      const att = assetByFile(pack, "attacker-strike.webp");
      const def = assetByFile(pack, "defender-hit.webp");
      let stageUnion: SpriteBounds | null = null;

      if (att) {
        ctx.save();
        ctx.translate(layout.attFootX, layout.floorY);
        ctx.rotate(attLean);
        drawSprite(ctx, att.img, att.meta, 0, 0, layout.scale, { squashY: attSquashY });
        ctx.restore();
        stageUnion = spriteBounds(att.img, att.meta, layout.attFootX, layout.floorY, layout.scale, {
          squashY: attSquashY,
          rotation: attLean,
        });
      }
      if (def) {
        drawSprite(ctx, def.img, def.meta, layout.defFootX, layout.floorY, layout.scale);
        const defB = spriteBounds(def.img, def.meta, layout.defFootX, layout.floorY, layout.scale);
        stageUnion = stageUnion ? unionBounds(stageUnion, defB) : defB;
      }

      let contactX = (layout.attFootX + layout.defFootX) / 2;
      let contactY = layout.floorY - h * 0.2;
      if (att?.meta.fistTip) {
        const fist = spritePointAt(att.img, att.meta, layout.attFootX, layout.floorY, layout.scale, att.meta.fistTip, {
          squashY: attSquashY,
          rotation: attLean,
        });
        contactX = fist.x;
        contactY = fist.y;
      }

      sparkAt(ctx, pack, contactX, contactY, layout.scale);

      let subject: OgSubjectBounds | null = stageUnion
        ? { left: stageUnion.left, top: stageUnion.top, right: stageUnion.right, bottom: stageUnion.bottom }
        : null;
      const sparkR = 16 + layout.scale * 10;
      subject = subject
        ? unionOgBounds(subject, {
            left: contactX - sparkR,
            top: contactY - sparkR,
            right: contactX + sparkR,
            bottom: contactY + sparkR,
          })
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