import test from "node:test";
import assert from "node:assert/strict";
import {
  SCENARIOS,
  DEFAULT_PROB,
  assertBackdropCoversWidth,
  assertDecisionTheoryLayout,
  layoutChart,
  layoutScene,
} from "../src/lib/decision-theory-layout.mjs";

const SCENARIO_KEYS = Object.keys(SCENARIOS);
const WIDTHS = [320, 390, 1440];
const HEIGHT = 380;

for (const ww of WIDTHS) {
  for (const scenarioKey of SCENARIO_KEYS) {
    test(`decision-theory layout idle (${scenarioKey} @ ${ww}px)`, () => {
      const err = assertDecisionTheoryLayout(ww, HEIGHT, scenarioKey, {
        probPct: DEFAULT_PROB[scenarioKey],
        forkPulse: 0,
      });
      assert.equal(err, null, err ?? "layout");
    });

    test(`decision-theory layout mid-pick (${scenarioKey} @ ${ww}px)`, () => {
      const err = assertDecisionTheoryLayout(ww, HEIGHT, scenarioKey, {
        probPct: DEFAULT_PROB[scenarioKey],
        forkPulse: 1,
      });
      assert.equal(err, null, err ?? "layout pick");
    });
  }
}

for (const ww of WIDTHS) {
  test(`decision-theory backdrop covers width @ ${ww}px`, () => {
    const err = assertBackdropCoversWidth(ww, HEIGHT);
    assert.equal(err, null, err ?? "backdrop gap");
  });
}

test("commute payoff value strings are not ellipsis-truncated at 320px", () => {
  const scene = layoutScene(320, HEIGHT, "commute", 40);
  const rows = scene.payoffRows;
  assert.match(rows[0].valEvent, /→ 22$/);
  assert.match(rows[1].valEvent, /→ 58$/);
  assert.doesNotMatch(rows[0].valEvent, /…/);
});

test("decision-theory coins hidden on mobile", () => {
  const scene = layoutScene(320, HEIGHT, "picnic", 40);
  assert.equal(scene.coins.show, false);
  const wide = layoutScene(1440, HEIGHT, "picnic", 40);
  assert.equal(wide.coins.show, true);
});

for (const probPct of [5, 95]) {
  for (const ww of WIDTHS) {
    test(`picnic slider extreme ${probPct}% @ ${ww}px`, () => {
      const err = assertDecisionTheoryLayout(ww, HEIGHT, "picnic", { probPct, forkPulse: 0 });
      assert.equal(err, null, err ?? "layout");
    });
  }
}

test("decision-theory chart inner width keeps padding at 320px", () => {
  const chart = layoutChart(320, HEIGHT);
  assert.ok(chart.innerW > 0);
  assert.ok(chart.innerR <= chart.left + chart.w - 4);
});