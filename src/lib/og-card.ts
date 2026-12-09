export const OG_CARD_WIDTH = 1200;
export const OG_CARD_HEIGHT = 630;
export const OG_TEXT_WIDTH = OG_CARD_WIDTH * 0.4;
export const OG_SCENE_WIDTH = OG_CARD_WIDTH - OG_TEXT_WIDTH;
export const OG_SCENE_HEIGHT = OG_CARD_HEIGHT;

export type OgSubjectBounds = {
  left: number;
  top: number;
  right: number;
  bottom: number;
};

export function unionOgBounds(a: OgSubjectBounds, b: OgSubjectBounds): OgSubjectBounds {
  return {
    left: Math.min(a.left, b.left),
    top: Math.min(a.top, b.top),
    right: Math.max(a.right, b.right),
    bottom: Math.max(a.bottom, b.bottom),
  };
}

/** Publish subject ink + ready flag for Playwright OG capture. */
export function finishOgCardCanvas(
  canvas: HTMLCanvasElement,
  subject: OgSubjectBounds | null,
  sceneW: number,
  sceneH: number
) {
  const pad = 6;
  if (subject) {
    const inFrame =
      subject.left >= pad &&
      subject.top >= pad &&
      subject.right <= sceneW - pad &&
      subject.bottom <= sceneH - pad;
    canvas.dataset.dtOgSubjectOk = inFrame ? "1" : "0";
    canvas.dataset.dtOgSubjectLeft = String(subject.left);
    canvas.dataset.dtOgSubjectTop = String(subject.top);
    canvas.dataset.dtOgSubjectRight = String(subject.right);
    canvas.dataset.dtOgSubjectBottom = String(subject.bottom);
  } else {
    delete canvas.dataset.dtOgSubjectOk;
  }
  canvas.dataset.dtOgSceneReady = "1";
}