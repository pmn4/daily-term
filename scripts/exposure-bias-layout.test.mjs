import test from "node:test";
import assert from "node:assert/strict";
import {
  assertAudienceMinHeight,
  assertAudienceNoOverlap,
  assertLayoutNonOverlap,
  assertRobotMinHeight,
  estimateRobotRect,
  layoutScene,
} from "../src/lib/exposure-bias-layout.mjs";

const CASES = [
  { w: 320, h: 400 },
  { w: 362, h: 316 },
  { w: 390, h: 400 },
  { w: 390, h: 844 },
  { w: 1440, h: 420 },
];

for (const { w, h } of CASES) {
  test(`exposure-bias layout has no region overlap at ${w}x${h}`, () => {
    const err = assertLayoutNonOverlap(w, h);
    assert.equal(err, null, err ?? "overlap");
    const audErr = assertAudienceNoOverlap(w, h);
    assert.equal(audErr, null, audErr ?? "audience overlap");
    const audHErr = assertAudienceMinHeight(w, h);
    assert.equal(audHErr, null, audHErr ?? "audience too short");
    const layout = layoutScene(w, h);
    assert.ok(layout.cardH >= 56);
    if (w < 520) assert.equal(layout.robotBelow, true);
    else assert.equal(layout.robotBelow, false);
    if (w >= 1440) {
      assert.ok(layout.robotColumnW >= 88);
    }
  });
}

for (const { w, h } of [
  { w: 320, h: 400 },
  { w: 390, h: 400 },
  { w: 390, h: 844 },
  { w: 1440, h: 420 },
]) {
  test(`exposure-bias audience ink height >= 15% canvas at ${w}x${h}`, () => {
    const err = assertAudienceMinHeight(w, h);
    assert.equal(err, null, err ?? "audience too short");
  });
}

for (const { w, h } of [
  { w: 320, h: 400 },
  { w: 390, h: 400 },
  { w: 390, h: 844 },
  { w: 1440, h: 420 },
]) {
  test(`exposure-bias robot ink height >= 28% canvas at ${w}x${h}`, () => {
    const err = assertRobotMinHeight(w, h);
    assert.equal(err, null, err ?? "robot too short");
  });
}

test("exposure-bias mobile robot ink sits below card shelf", () => {
  const w = 362;
  const h = 316;
  const layout = layoutScene(w, h);
  const robot = estimateRobotRect(layout, w, h);
  assert.ok(robot.y >= layout.cardRowBottom + 8, `robot y ${robot.y} vs shelf ${layout.cardRowBottom}`);
});