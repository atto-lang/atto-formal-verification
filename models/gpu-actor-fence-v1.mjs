// Independent finite-state reference, NOT a compiler or device proof.
// One logical actor; two generations; at most one turn per generation.
// Explicitly model cancellation as intent, and fence as quiescence.
// Run: node models/gpu-actor-fence-v1.mjs
import assert from 'node:assert/strict';

const initial = { gen: 0, flight: -1, cancelled: false, lost: false,
  fenced: false, closed: false, committed: 0, seen: 0 };

function successors(s) {
  const out = [];
  const add = (event, patch) => out.push([event, {...s, ...patch}]);
  const bit = 1 << s.gen;
  if (!s.closed && !s.lost && s.flight === -1 && !(s.seen & bit))
    add('dispatch', {flight:s.gen, seen:s.seen | bit, cancelled:false, fenced:false});
  if (s.flight !== -1 && !s.cancelled) add('cancel', {cancelled:true});
  if (!s.lost) add('device-loss', {lost:true, closed:true});
  if (!s.closed) add('close', {closed:true, cancelled:true});
  if (s.flight !== -1 && !s.fenced) add('fence', {fenced:true});
  if (s.flight !== -1 && s.fenced) {
    add('failed-terminal', {flight:-1, fenced:false});
    if (!s.cancelled && !s.closed && !s.lost && s.flight === s.gen)
      add('successful-terminal', {flight:-1, fenced:false, committed:s.committed | bit});
  }
  if (s.closed && s.flight === -1 && !s.lost && s.gen === 0)
    add('migrate', {gen:1, closed:false, cancelled:false, fenced:false});
  // Stale/duplicate callbacks and spurious nonterminal notifications are no-ops.
  add('stale-callback', {});
  return out;
}

const visited = new Set();
const queue = [initial];
let transitions = 0;
let successes = 0;
let migrations = 0;
while (queue.length) {
  const s = queue.shift();
  const key = JSON.stringify(s);
  if (visited.has(key)) continue;
  visited.add(key);
  assert.ok(s.flight === -1 || s.flight === s.gen);
  assert.equal(s.committed & ~s.seen, 0);
  for (const [event, t] of successors(s)) {
    transitions++;
    if (event === 'successful-terminal') {
      successes++;
      assert.ok(s.fenced && !s.cancelled && !s.closed && !s.lost);
      assert.equal(s.flight, s.gen);
      assert.equal(s.committed & (1 << s.gen), 0);
      assert.equal(t.committed, s.committed | (1 << s.gen));
    } else {
      assert.equal(t.committed, s.committed);
    }
    if (s.flight !== -1 && t.flight === -1) assert.ok(s.fenced);
    if (event === 'migrate') {
      migrations++;
      assert.equal(s.flight, -1);
      assert.ok(s.closed && !s.lost);
      assert.equal(t.gen, s.gen + 1);
    }
    queue.push(t);
  }
}
assert.ok(successes > 0 && migrations > 0);
console.log(JSON.stringify({kind:'bounded-host-model', states:visited.size, transitions,
  successes, migrations, physicalGpu:'NOT_EXECUTED', compilerGuest:'NOT_EXECUTED'}));
// Bound limitations: no multi-actor interference, byte ownership, fairness,
// provider authentication, arbitrary generations, or liveness. Extend before
// using this as an implementation refinement obligation.
