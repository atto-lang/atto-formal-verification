"""Finite-state code-version lease contract, not a production refinement proof.
Two actors on independent devices, three code versions, two turns per actor.
A successful terminal event requires a trusted fence and exact ticket identity.
"""
from collections import deque
from itertools import product

# (current version, loaded-version bitmask, slots)
# slot: (issued, retired, leased version or -1, fenced, device lost, publications)
INITIAL = (0, 1, ((0, 0, -1, False, False, 0),) * 2)
EVENTS = [('load',), *[('unload', v) for v in range(3)]]
for actor in range(2):
    EVENTS.extend([('dispatch', actor), ('loss', actor)])
    EVENTS.extend((kind, actor, owner, version, seq)
                  for kind, owner, version, seq in product(('fence', 'finish'), range(2), range(3), (1, 2)))


def step(s, e, fault=None):
    current, loaded, slots = s
    kind = e[0]
    if kind == 'load':
        if current == 2:
            return None
        return (current + 1, loaded | (1 << (current + 1)), slots)
    if kind == 'unload':
        v = e[1]
        if not loaded & (1 << v) or v == current:
            return None
        if any(x[2] == v for x in slots) and fault != 'premature-unload':
            return None
        return (current, loaded & ~(1 << v), slots)
    actor = e[1]
    issued, retired, lease, fenced, lost, published = slots[actor]
    if kind == 'dispatch':
        if issued == 2 or lease != -1 or lost:
            return None
        selected = current if fault != 'old-dispatch' or current == 0 else current - 1
        y = (issued + 1, retired, selected, False, lost, published)
    elif kind == 'loss':
        if lost:
            return None
        y = (issued, retired, lease, fenced, True, published)
        if fault == 'loss-release' and lease != -1:
            y = (issued, issued, -1, False, True, published)
    else:
        _, _, owner, version, seq = e
        if lease == -1:
            return None
        if owner != actor and fault != 'wrong-actor':
            return None
        if version != lease and fault != 'wrong-version':
            return None
        if seq != issued and fault != 'stale-turn':
            return None
        if kind == 'fence':
            if fenced:
                return None
            y = (issued, retired, lease, True, lost, published)
        else:
            if not fenced and fault != 'early-release':
                return None
            y = (issued, issued, -1, False, lost,
                 published + int(not lost or fault == 'loss-publish'))
    return (current, loaded, tuple(y if i == actor else x for i, x in enumerate(slots)))


def verify(s, e, t):
    cur, loaded, slots = s
    nxt, mask, after = t
    kind = e[0]
    assert mask & (1 << nxt), 'active code not loaded'
    for issued, retired, lease, fenced, lost, published in after:
        assert 0 <= retired <= issued <= 2, 'turn bounds'
        assert issued - retired == int(lease != -1), 'lease conservation'
        assert not fenced or lease != -1, 'orphan fence'
        assert lease == -1 or mask & (1 << lease), 'unloaded code still leased'
        assert 0 <= published <= retired, 'publication bounds'
    if kind == 'load':
        assert nxt == cur + 1 and mask == loaded | (1 << nxt), 'version identity'
        assert slots == after, 'hotload changes in-flight turn'
    elif kind == 'unload':
        assert e[1] != cur and all(x[2] != e[1] for x in slots), 'unload with active lease'
        assert nxt == cur and slots == after, 'unload mutates actor'
    else:
        actor = e[1]
        x, y = slots[actor], after[actor]
        assert slots[1-actor] == after[1-actor], 'sibling actor modified'
        assert nxt == cur and mask == loaded, 'actor changes code registry'
        if kind == 'dispatch':
            assert y[2] == cur, 'dispatch uses retired version'
        elif kind == 'loss':
            assert y[:4] == x[:4] and y[5] == x[5], 'device loss releases live lease'
        else:
            assert e[2] == actor, 'wrong actor ticket'
            assert e[3] == x[2], 'wrong code version ticket'
            assert e[4] == x[0], 'stale turn ticket'
            if kind == 'finish':
                assert x[3], 'terminal release before fence'
                assert y[5] == x[5] + int(not x[4]), 'publication after loss'
                assert y[2] == -1 and y[1] == x[0], 'terminal loan not retired'


def explore(fault=None):
    queue = deque([INITIAL]); seen = {INITIAL}
    transitions = rejected = overlaps = retired_old = 0
    while queue:
        s = queue.popleft()
        for e in EVENTS:
            t = step(s, e, fault)
            if t is None:
                rejected += 1
                continue
            try:
                verify(s, e, t)
            except AssertionError as exc:
                return {'counterexample': str(exc), 'event': e, 'state': s}
            transitions += 1
            if e[0] == 'load' and any(x[2] != -1 for x in s[2]):
                overlaps += 1
            if e[0] == 'unload':
                retired_old += 1
            if t not in seen:
                seen.add(t); queue.append(t)
    return dict(states=len(seen), transitions=transitions, rejected=rejected,
                hotloads_with_live_lease=overlaps, old_version_retirements=retired_old)


if __name__ == '__main__':
    import json
    baseline = explore()
    assert 'counterexample' not in baseline
    assert baseline['hotloads_with_live_lease'] and baseline['old_version_retirements']
    mutants = {}
    for fault in ('premature-unload', 'old-dispatch', 'loss-release', 'wrong-actor',
                  'wrong-version', 'stale-turn', 'early-release', 'loss-publish'):
        result = explore(fault)
        assert 'counterexample' in result, f'mutation escaped: {fault}'
        mutants[fault] = result['counterexample']
    print(json.dumps({'scope': 'BOUNDED_MODEL_ONLY', 'baseline': baseline,
                      'mutations': mutants}, indent=2))
