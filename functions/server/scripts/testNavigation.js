/**
 * Navigation regression tests — deterministic turn-by-turn logic.
 * Run: node server/scripts/testNavigation.js
 * (Uses the client util via a tiny ES-module loader shim through node's ESM.)
 */
const { execSync } = require('child_process');
const fs = require('fs');
const path = require('path');

// Transpile-free: evaluate the ES module by converting exports to CommonJS in memory.
const src = fs.readFileSync(
  path.resolve(__dirname, '../../client/src/utils/navigation.js'), 'utf8'
);
const cjs = src
  .replace(/^export function (\w+)/gm, 'function $1')
  .replace(/^export \{[^}]+\};?$/gm, '')
  + '\nmodule.exports = { ROOMS, CONNECTIONS, roomById, findRoute, buildSteps, routeSummary, isValidRoom, reachable };';
const module_ = { exports: {} };
new Function('module', cjs)(module_);
const nav = module_.exports;

let passed = 0, failed = 0;
const check = (name, cond, detail = '') => {
  if (cond) { passed++; console.log('  PASS ✓ ' + name); }
  else { failed++; console.log('  FAIL ✗ ' + name + (detail ? ' — ' + String(detail).slice(0, 110) : '')); }
};

// --- Route calculation ---
check('entrance→pharmacy route found', nav.reachable('entrance', 'pharmacy'));
check('entrance→pharmacy passes waiting', nav.findRoute('entrance', 'pharmacy').includes('waiting'));
const r1 = nav.findRoute('entrance', 'pharmacy');
check('route starts at start', r1[0] === 'entrance');
check('route ends at destination', r1[r1.length - 1] === 'pharmacy');
check('same start+dest returns single step', nav.findRoute('entrance', 'entrance').length === 1);
check('invalid room → null route', nav.findRoute('entrance', 'nope') === null);
check('invalid start → null route', nav.findRoute('nope', 'pharmacy') === null);
check('all room pairs reachable', (() => {
  for (const a of nav.ROOMS) for (const b of nav.ROOMS) {
    if (a.id !== b.id && !nav.findRoute(a.id, b.id)) return false;
  }
  return true;
})());

// --- Steps + turns ---
const steps1 = nav.buildSteps(nav.findRoute('entrance', 'consultA')); // entrance>waiting>counter>consultA
check('first step is start', steps1[0].kind === 'start');
check('last step is arrive', steps1[steps1.length - 1].kind === 'arrive');
check('start step orientation-neutral when orientation unknown', steps1[0].orientationKnown === false);

// entrance→pharmacy shortest: entrance>waiting>consultB>pharmacy — all eastward = straight.
const turnStep = steps1.find((s) => s.viaId === 'waiting' && s.kind === 'turn');
check('entrance→consultA turns left at waiting (east→north)', turnStep && turnStep.turn === 'left', JSON.stringify(steps1.map(s => ({ kind: s.kind, turn: s.turn }))));

// Reverse: pharmacy→entrance must turn RIGHT at waiting (mirror correctness).
const stepsRev = nav.buildSteps(nav.findRoute('consultA', 'entrance')); // reverse of the above
const revTurn = stepsRev.find((s) => s.viaId === 'waiting' && s.kind === 'turn');
check('reversed route turns right at waiting (mirror of left)', revTurn && revTurn.turn === 'right', JSON.stringify(stepsRev.map(s => ({ kind: s.kind, turn: s.turn }))));

// Multi-turn route: counter→lifts via consultB or consultA (multiple turns exist)
const stepsMulti = nav.buildSteps(nav.findRoute('entrance', 'lifts')); // entrance>waiting>toilets>lifts
check('multi-turn route has 2 turns (right then left)', stepsMulti.filter((s) => s.turn).length === 2, JSON.stringify(stepsMulti.map(s => s.turn)));

// Orientation known: first instruction carries absolute heading
const stepsO = nav.buildSteps(nav.findRoute('entrance', 'pharmacy'), 'east');
check('orientation-known start records heading', stepsO[0].orientationKnown === true && stepsO[0].heading === 'east');

// U-turn detection: counter→counter impossible; consultA→counter→waiting is a
// reverse of counter→waiting... use toilets→waiting→counter? waiting(150,150)→toilets(150,250) south,
// toilets back to waiting north = uturn at toilets.
// U-turns never arise from BFS shortest paths (no revisits) — unit-test the generator on a hand-built backtrack path
const stepsT = nav.buildSteps(['consultB', 'pharmacy', 'consultB']); // walk out and back
const uturn = stepsT.find((s) => s.uturn);
check('backtrack produces uturn', Boolean(uturn), JSON.stringify(stepsT.map(s => ({ kind: s.kind, turn: s.turn }))));

// Pass-through: route passing consultA to pharmacy via consultB should mark pass steps
const stepsPass = nav.buildSteps(nav.findRoute('counter', 'pharmacy'));
check('pass steps exist for straight-through rooms', stepsPass.some((s) => s.kind === 'pass'), JSON.stringify(stepsPass.map(s => s.kind)));

// Summary
const sum = nav.routeSummary(nav.findRoute('entrance', 'pharmacy'));
check('summary counts total steps', sum.totalSteps === steps1.length);
const sumTurns = nav.routeSummary(nav.findRoute('entrance', 'consultA'));
check('summary counts turns (entrance→consultA = 2)', sumTurns.turns === 2);

console.log(`\n================\nNAVIGATION: ${passed} passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
