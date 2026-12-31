import assert from "node:assert/strict";
import test from "node:test";
import { canHoldElection, pickElectionWinner } from "../src/lib/leader-election-sim.mjs";

const nodes = (states) => states.map(([id, alive, isLeader]) => ({ id, alive, isLeader }));

test("pickElectionWinner needs quorum of 2", () => {
  assert.equal(pickElectionWinner(nodes([["A", true, false]])), null);
  assert.equal(pickElectionWinner(nodes([["A", true, false], ["B", true, false]])), "B");
  assert.equal(
    pickElectionWinner(nodes([["A", true, false], ["B", true, false], ["C", true, false]])),
    "C"
  );
});

test("canHoldElection matches quorum rule", () => {
  assert.equal(canHoldElection(nodes([["A", true, false]])), false);
  assert.equal(canHoldElection(nodes([["A", true, false], ["B", true, false]])), true);
});