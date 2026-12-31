/** Pure leader-election toy rules for demo + tests. */

const QUORUM = 2;

export function pickElectionWinner(nodes) {
  const alive = nodes.filter((n) => n.alive);
  if (alive.length < QUORUM) return null;
  const candidate = [...alive].sort((a, b) => b.id.localeCompare(a.id))[0].id;
  return alive.length >= QUORUM ? candidate : null;
}

export function countLeaders(nodes) {
  return nodes.filter((n) => n.alive && n.isLeader).length;
}

export function canHoldElection(nodes) {
  return nodes.filter((n) => n.alive).length >= QUORUM;
}