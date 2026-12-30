import test from "node:test";
import assert from "node:assert/strict";
import {
  SCENARIOS,
  assertBackdropCoversWidth,
  assertCoinsClearOfPayoffs,
  assertDecisionTheoryLayout,
  assertForkFxPlacement,
  assertPayoffsFitInnerPanel,
  layoutChart,
} from "../src/lib/decision-theory-layout.mjs";

const SCENARIO_KEYS = Object.keys(SCENARIOS);
const WIDTHS = [320, 390, 1440];
const HEIGHT = 380;

for (const ww of WIDTHS) {
  for (const scenarioKey of SCENARIO_KEYS) {
    test(`decision-theory payoffs fit panel (${scenarioKey} @ ${ww}px)`, () => {
      const err = assertPayoffsFitInnerPanel(ww, HEIGHT, scenarioKey);
      assert.equal(err, null, err ?? "overflow");
    });
  }
}

for (const ww of WIDTHS) {
  test(`decision-theory FX placement @ ${ww}px`, () => {
    const err = assertForkFxPlacement(ww, HEIGHT);
    assert.equal(err, null, err ?? "fx overlap");
  });
}

for (const ww of WIDTHS) {
  for (const scenarioKey of SCENARIO_KEYS) {
    test(`decision-theory coins clear of payoffs (${scenarioKey} @ ${ww}px)`, () => {
      const err = assertCoinsClearOfPayoffs(ww, HEIGHT, scenarioKey);
      assert.equal(err, null, err ?? "coins overlap");
    });
  }
}

for (const ww of WIDTHS) {
  test(`decision-theory backdrop covers width @ ${ww}px`, () => {
    const err = assertBackdropCoversWidth(ww, HEIGHT);
    assert.equal(err, null, err ?? "backdrop gap");
  });
}

for (const ww of WIDTHS) {
  for (const scenarioKey of SCENARIO_KEYS) {
    test(`decision-theory combined layout (${scenarioKey} @ ${ww}px)`, () => {
      const err = assertDecisionTheoryLayout(ww, HEIGHT, scenarioKey);
      assert.equal(err, null, err ?? "layout");
    });
  }
}

test("decision-theory chart inner width keeps padding at 320px", () => {
  const chart = layoutChart(320, HEIGHT);
  assert.ok(chart.innerW > 0);
  assert.ok(chart.innerR <= chart.left + chart.w - 4);
});