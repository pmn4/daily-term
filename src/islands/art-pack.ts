/** Illustrated art pack loader + canvas draw helpers. ~Nas (probably) */

export type ArtAnchor = { x: number; y: number };

export type ArtAssetMeta = {
  file: string;
  role: string;
  width?: number;
  height?: number;
  anchor?: ArtAnchor;
  /** Strike contact / fist tip in sprite pixel space (e.g. punch pose). */
  fistTip?: ArtAnchor;
  parallax?: number;
  tileX?: boolean;
  imageRendering?: "pixelated" | "auto";
  set?: string;
  notes?: string;
};

export type ArtPack = {
  slug: string;
  assets: ArtAssetMeta[];
  images: Map<string, HTMLImageElement>;
  metaByFile: Map<string, ArtAssetMeta>;
  ready: boolean;
};

export type LoadedArtPack = ArtPack & { ready: true };

const DEMO_ROLES = new Set(["og", "og-fallback"]);

function artUrl(slug: string, file: string) {
  const base = import.meta.env.BASE_URL;
  return `${base}art/${slug}/${file}`;
}

export async function loadArtPack(slug: string, opts?: { includeOg?: boolean }): Promise<ArtPack> {
  const base = import.meta.env.BASE_URL;
  const manifestRes = await fetch(`${base}art/${slug}/art.json`);
  if (!manifestRes.ok) throw new Error(`art.json missing for ${slug}`);
  const manifest = (await manifestRes.json()) as {
    slug: string;
    assets: ArtAssetMeta[];
  };

  const images = new Map<string, HTMLImageElement>();
  const metaByFile = new Map<string, ArtAssetMeta>();

  const toLoad = manifest.assets.filter(
    (a) => opts?.includeOg || (a.role !== "og" && a.role !== "og-fallback")
  );

  await Promise.all(
    toLoad.map(
      (asset) =>
        new Promise<void>((resolve, reject) => {
          metaByFile.set(asset.file, asset);
          const img = new Image();
          img.decoding = "async";
          img.onload = () => {
            images.set(asset.file, img);
            resolve();
          };
          img.onerror = () => reject(new Error(`Failed to load ${asset.file}`));
          img.src = artUrl(slug, asset.file);
        })
    )
  );

  return {
    slug,
    assets: manifest.assets,
    images,
    metaByFile,
    ready: true,
  };
}

export function assetByRole(pack: ArtPack, role: string): { img: HTMLImageElement; meta: ArtAssetMeta } | null {
  const meta = pack.assets.find((a) => a.role === role);
  if (!meta) return null;
  const img = pack.images.get(meta.file);
  if (!img) return null;
  return { img, meta };
}

export function assetByFile(pack: ArtPack, file: string): { img: HTMLImageElement; meta: ArtAssetMeta } | null {
  const meta = pack.metaByFile.get(file);
  if (!meta) return null;
  const img = pack.images.get(file);
  if (!img) return null;
  return { img, meta };
}

/** Minimum pixel-art scale — keeps coyote readable without forcing 1x on short stages. */
const MIN_PIXEL_ART_SCALE = 0.38;

/** Scale for a target drawable height; pixel art may go below 1x (crisp, no smoothing). */
export function pixelScaleForHeight(img: HTMLImageElement, meta: ArtAssetMeta, targetHeightPx: number) {
  const raw = targetHeightPx / img.height;
  if (meta.imageRendering === "pixelated") {
    return Math.max(MIN_PIXEL_ART_SCALE, raw);
  }
  return raw;
}

function resolveSpriteScale(meta: ArtAssetMeta, scale: number) {
  if (meta.imageRendering === "pixelated") {
    return Math.max(MIN_PIXEL_ART_SCALE, scale);
  }
  return scale;
}

export type SpriteBounds = { left: number; top: number; right: number; bottom: number };

/** Screen-space AABB for a sprite drawn with `drawSprite` (no rotation). */
export function spriteBounds(
  img: HTMLImageElement,
  meta: ArtAssetMeta,
  footX: number,
  footY: number,
  scale: number,
  opts?: { flipX?: boolean; squashY?: number; squashX?: number }
): SpriteBounds {
  const ax = meta.anchor?.x ?? img.width / 2;
  const ay = meta.anchor?.y ?? img.height;
  const pixel = meta.imageRendering === "pixelated";
  const s = resolveSpriteScale(meta, scale);
  const sx = (opts?.squashX ?? 1) * s;
  const sy = (opts?.squashY ?? 1) * s;
  const w = img.width * sx;
  const h = img.height * sy;
  let left: number;
  let right: number;
  if (opts?.flipX) {
    right = footX + ax * sx;
    left = right - w;
  } else {
    left = footX - ax * sx;
    right = left + w;
  }
  const top = footY - ay * sy;
  const bottom = top + h;
  return { left, top, right, bottom };
}

export function unionBounds(a: SpriteBounds, b: SpriteBounds): SpriteBounds {
  return {
    left: Math.min(a.left, b.left),
    top: Math.min(a.top, b.top),
    right: Math.max(a.right, b.right),
    bottom: Math.max(a.bottom, b.bottom),
  };
}

export function boundsOverlap(a: SpriteBounds, b: SpriteBounds): boolean {
  return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
}

/** Map a sprite-local point (image px) to lane space, matching foot-anchor + lean draw. */
export function spritePointAt(
  img: HTMLImageElement,
  meta: ArtAssetMeta,
  footX: number,
  footY: number,
  scale: number,
  point: ArtAnchor,
  opts?: { flipX?: boolean; squashY?: number; squashX?: number; rotation?: number }
): { x: number; y: number } {
  const ax = meta.anchor?.x ?? img.width / 2;
  const ay = meta.anchor?.y ?? img.height;
  const s = resolveSpriteScale(meta, scale);
  const sx = (opts?.squashX ?? 1) * s;
  const sy = (opts?.squashY ?? 1) * s;
  let lx = (point.x - ax) * (opts?.flipX ? -sx : sx);
  let ly = (point.y - ay) * sy;
  const rot = opts?.rotation ?? 0;
  if (rot) {
    const cos = Math.cos(rot);
    const sin = Math.sin(rot);
    const rx = lx * cos - ly * sin;
    const ry = lx * sin + ly * cos;
    lx = rx;
    ly = ry;
  }
  return { x: footX + lx, y: footY + ly };
}

/** Chest/torso hit box inside a defender sprite AABB (for spark overlap QA). */
export function defenderTorsoBounds(sprite: SpriteBounds): SpriteBounds {
  const w = sprite.right - sprite.left;
  const h = sprite.bottom - sprite.top;
  const cx = (sprite.left + sprite.right) / 2;
  const chestY = sprite.top + h * 0.36;
  const tw = w * 0.55;
  const th = h * 0.4;
  return {
    left: cx - tw / 2,
    right: cx + tw / 2,
    top: chestY - th / 2,
    bottom: chestY + th / 2,
  };
}

/** Expose demo metrics for Playwright (`check:visual`). */
export function reportStageCharacterMetrics(
  canvas: HTMLCanvasElement | null,
  bounds: SpriteBounds | null,
  stageW: number,
  stageH: number
) {
  if (!canvas) return;
  if (!bounds) {
    delete canvas.dataset.dtCharHeightFrac;
    delete canvas.dataset.dtStageCharInBounds;
    return;
  }
  const height = bounds.bottom - bounds.top;
  const frac = height / stageH;
  const inBounds =
    bounds.top >= -4 &&
    bounds.bottom <= stageH + 4 &&
    bounds.left >= -4 &&
    bounds.right <= stageW + 4;
  canvas.dataset.dtCharHeightFrac = frac.toFixed(3);
  canvas.dataset.dtStageCharInBounds = inBounds ? "1" : "0";
}

export type HitstopSparkMetrics = {
  phase: number;
  sparkOpacity: number;
  sparkAreaFrac: number;
  fistX?: number;
  fistY?: number;
  sparkCx?: number;
  sparkCy?: number;
  sparkHalf?: number;
  torso?: SpriteBounds;
  laneW?: number;
};

/** Expose Hitstop spark metrics for `check:visual`. */
export function reportHitstopSparkMetrics(canvas: HTMLCanvasElement | null, metrics: HitstopSparkMetrics) {
  if (!canvas) return;
  canvas.dataset.dtHitstopPhase = metrics.phase.toFixed(4);
  canvas.dataset.dtHitstopSparkOpacity = metrics.sparkOpacity.toFixed(4);
  canvas.dataset.dtHitstopSparkAreaFrac = metrics.sparkAreaFrac.toFixed(4);
  if (metrics.fistX !== undefined) canvas.dataset.dtHitstopFistX = metrics.fistX.toFixed(2);
  if (metrics.fistY !== undefined) canvas.dataset.dtHitstopFistY = metrics.fistY.toFixed(2);
  if (metrics.sparkCx !== undefined) canvas.dataset.dtHitstopSparkCx = metrics.sparkCx.toFixed(2);
  if (metrics.sparkCy !== undefined) canvas.dataset.dtHitstopSparkCy = metrics.sparkCy.toFixed(2);
  if (metrics.sparkHalf !== undefined) canvas.dataset.dtHitstopSparkHalf = metrics.sparkHalf.toFixed(2);
  if (metrics.torso) {
    canvas.dataset.dtHitstopTorsoL = metrics.torso.left.toFixed(2);
    canvas.dataset.dtHitstopTorsoR = metrics.torso.right.toFixed(2);
    canvas.dataset.dtHitstopTorsoT = metrics.torso.top.toFixed(2);
    canvas.dataset.dtHitstopTorsoB = metrics.torso.bottom.toFixed(2);
  }
  if (metrics.laneW !== undefined) canvas.dataset.dtHitstopLaneW = metrics.laneW.toFixed(2);
}

/** Draw sprite with foot anchor at world (footX, footY). */
export function drawSprite(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  meta: ArtAssetMeta,
  footX: number,
  footY: number,
  scale: number,
  opts?: {
    flipX?: boolean;
    alpha?: number;
    squashY?: number;
    squashX?: number;
    rotation?: number;
  }
) {
  const ax = meta.anchor?.x ?? img.width / 2;
  const ay = meta.anchor?.y ?? img.height;
  const pixel = meta.imageRendering === "pixelated";
  const s = resolveSpriteScale(meta, scale);
  const sy = (opts?.squashY ?? 1) * s;
  const sx = (opts?.squashX ?? 1) * s;

  ctx.save();
  if (opts?.alpha !== undefined) ctx.globalAlpha = opts.alpha;
  ctx.imageSmoothingEnabled = !pixel;
  ctx.translate(footX, footY);
  if (opts?.rotation) ctx.rotate(opts.rotation);
  ctx.scale(opts?.flipX ? -sx : sx, sy);
  ctx.drawImage(img, -ax, -ay);
  ctx.restore();
}

function wrapScroll(scroll: number, period: number) {
  return ((scroll % period) + period) % period;
}

/** Tiled parallax layer; `cameraX` is world scroll. Full canvas width, seamless when `tileX`. */
export function drawParallaxLayer(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  meta: ArtAssetMeta,
  cameraX: number,
  canvasW: number,
  canvasH: number,
  align: "cover-sky" | "bottom" | "cover"
) {
  const parallax = meta.parallax ?? 0;
  const pixelated = meta.imageRendering === "pixelated" || meta.tileX === true;
  ctx.save();
  ctx.imageSmoothingEnabled = !pixelated;

  if (align === "cover-sky" || align === "cover") {
    const scale = Math.max(canvasW / img.width, canvasH / img.height);
    const dw = img.width * scale;
    const dh = img.height * scale;
    const y = canvasH - dh;
    const scroll = wrapScroll(cameraX * parallax * scale, dw);
    for (let x = -scroll - dw; x < canvasW + dw; x += dw) {
      const drawX = pixelated ? Math.round(x) : x;
      ctx.drawImage(img, drawX, pixelated ? Math.round(y) : y, dw, dh);
    }
  } else {
    const scale = canvasW / img.width;
    const tileW = meta.tileX ? Math.round(img.width * scale) : img.width * scale;
    const dh = meta.tileX ? Math.round(img.height * scale) : img.height * scale;
    const oy = canvasH - dh;
    const scroll = wrapScroll(cameraX * parallax * scale, tileW);
    for (let x = -scroll - tileW; x < canvasW + tileW; x += tileW) {
      const drawX = pixelated ? Math.round(x) : x;
      ctx.drawImage(img, drawX, pixelated ? Math.round(oy) : oy, tileW, dh);
    }
  }
  ctx.restore();
}

/** Tasteful loading skeleton */
export function drawArtSkeleton(ctx: CanvasRenderingContext2D, w: number, h: number, accent = "#5eead4") {
  ctx.fillStyle = "#0a0f18";
  ctx.fillRect(0, 0, w, h);
  const t = Date.now() / 900;
  ctx.strokeStyle = `${accent}44`;
  ctx.lineWidth = 2;
  for (let i = 0; i < 6; i++) {
    const y = h * (0.2 + i * 0.12);
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(w, y + Math.sin(t + i) * 8);
    ctx.stroke();
  }
  ctx.fillStyle = accent;
  ctx.globalAlpha = 0.35 + Math.sin(t * 2) * 0.15;
  const rx = w / 2 - 48;
  const ry = h / 2 - 56;
  const rw = 96;
  const rh = 112;
  const rad = 12;
  ctx.beginPath();
  ctx.moveTo(rx + rad, ry);
  ctx.arcTo(rx + rw, ry, rx + rw, ry + rh, rad);
  ctx.arcTo(rx + rw, ry + rh, rx, ry + rh, rad);
  ctx.arcTo(rx, ry + rh, rx, ry, rad);
  ctx.arcTo(rx, ry, rx + rw, ry, rad);
  ctx.closePath();
  ctx.fill();
  ctx.globalAlpha = 1;
  ctx.fillStyle = "#94a3b8";
  ctx.font = "600 13px system-ui, sans-serif";
  ctx.textAlign = "center";
  ctx.fillText("Loading illustrated art…", w / 2, h / 2 + 72);
  ctx.textAlign = "left";
}