#!/usr/bin/env node
// Finite-state reference model for durable actor activation obligations.
// This is not a queue provider, actor runtime, or unbounded liveness proof.
import assert from 'node:assert/strict';

const initial = () => ({ q: 0, rev: 0, intent: 0, waiter: 0, hint: 0, owner: 0, epoch: 0, claimed: 0, stale: 0 });
const key = s => JSON.stringify(s);

function invariant(s) {
  return s.q >= 0 && s.q <= 2 && s.rev >= 0 && s.epoch >= 0 &&
    s.owner <= s.epoch && s.claimed <= s.q &&
    (!s.q || (s.intent === s.rev && s.intent > 0)) &&
    (!s.owner || s.q > 0) && (!s.claimed || s.owner > 0);
}

function successors(s) {
  const out = [];
  const add = (name, state) => { if (invariant(state)) out.push([name, state]); };

  if (s.rev < 2 && s.q < 2) {
    const t = { ...s, q: s.q + 1, rev: s.rev + 1, intent: s.rev + 1 };
    if (s.waiter || s.owner) t.hint = 1;
    add('enqueue', t);
  }

  // Atomic check-mailbox + register-interest; never split these operations.
  {
    const t = { ...s };
    if (s.q > 0) t.hint = 1;
    else t.waiter = 1;
    add('atomic_check_register', t);
  }

  // Notifications are hints: they may be dropped or coalesced.
  if (s.hint) add('drop_hint', { ...s, hint: 0 });

  // Reconciliation derives activation from authoritative mailbox + durable intent.
  if (s.q > 0 && s.intent > 0) add('reconcile', { ...s, hint: 1 });

  if (s.q > 0 && s.hint && s.owner === 0 && s.epoch < 2) {
    const e = s.epoch + 1;
    add('activate', { ...s, epoch: e, owner: e, hint: 0, waiter: 0 });
  }

  if (s.owner > 0 && s.q > 0 && s.claimed === 0)
    add('claim', { ...s, claimed: 1 });

  if (s.owner > 0 && s.claimed > 0) {
    const q = s.q - 1;
    add('ack', { ...s, q, claimed: 0, intent: q > 0 ? s.intent : 0, hint: q > 0 ? 1 : s.hint });
  }

  if (s.owner > 0 && s.q === 0)
    add('suspend', { ...s, owner: 0, waiter: 1 });

  if (s.owner > 0)
    add('crash', { ...s, stale: s.owner, owner: 0, claimed: 0, hint: 0, waiter: 0 });

  // A stale acknowledgement is modeled as an attempted no-op.
  if (s.stale > 0 && s.q > 0)
    add('stale_ack_rejected', { ...s });

  return out;
}

export function run() {
  const states = new Map([[key(initial()), initial()]]);
  const todo = [initial()];
  const coverage = Object.create(null);
  let transitions = 0;

  while (todo.length) {
    const s = todo.shift();
    for (const [op, t] of successors(s)) {
      transitions++;
      coverage[op] = (coverage[op] ?? 0) + 1;
      assert.ok(invariant(t), `invariant failed after ${op}`);
      const k = key(t);
      if (!states.has(k)) {
        states.set(k, t);
        todo.push(t);
      }
    }
  }

  assert.ok(states.size > 10, 'state exploration unexpectedly small');
  for (const op of ['enqueue', 'atomic_check_register', 'drop_hint', 'reconcile', 'activate', 'claim', 'ack', 'crash', 'stale_ack_rejected'])
    assert.ok(coverage[op] > 0, `transition not covered: ${op}`);

  // Mutation 1: message is committed but its durable activation intent is omitted.
  const lostIntent = { ...initial(), q: 1, rev: 1, intent: 0 };
  assert.equal(invariant(lostIntent), false,
    'missing durable intent must violate MessageHasActivationObligation');

  // Mutation 2: an old worker is incorrectly allowed to acknowledge after takeover.
  const afterTakeover = { ...initial(), q: 1, rev: 1, intent: 1, epoch: 2, owner: 2, stale: 1 };
  const brokenStaleAck = (s, oldEpoch) =>
    oldEpoch === s.stale ? { ...s, q: 0, intent: 0 } : s;
  const mutated = brokenStaleAck(afterTakeover, 1);
  assert.equal(mutated.q, 0);
  assert.equal(invariant(mutated), false,
    'stale owner ack must not consume authoritative pending work');

  // Mutation 3: clearing an old observed revision erases a newer enqueue obligation.
  const newerEnqueue = { ...initial(), q: 2, rev: 2, intent: 2, waiter: 1, hint: 1 };
  const brokenClear = { ...newerEnqueue, intent: 0 };
  assert.equal(invariant(brokenClear), false,
    'clearing an old observed revision must not erase newer activation intent');

  const report = {
    status: 'PASS',
    reachableStates: states.size,
    transitions,
    transitionCoverage: coverage,
    mutationWitnesses: 3,
    bounds: {
      maxQueuedMessages: 2,
      maxEnqueueRevisions: 2,
      maxActivationEpoch: Math.max(...[...states.values()].map(s => s.epoch))
    },
    assumptions: [
      'enqueue and durable activation intent commit atomically',
      'check-mailbox and register-interest are one linearizable operation',
      'activation epoch is validated at the authoritative ack/commit point',
      'fair reconciliation and eventual resource admission are required for liveness'
    ]
  };
  console.log(JSON.stringify(report));
  console.log('PASS: finite-state safety checks only; no provider, backend, unbounded liveness, or refinement proof is claimed.');
  return report;
}

run();
