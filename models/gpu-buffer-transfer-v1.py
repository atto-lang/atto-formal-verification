"""Bounded ownership-transfer oracle: two buffers, two transfers each, one DMA slot.
Device loss is global; a trusted fence is an abstract input, not a hardware proof.
"""
from collections import deque
from itertools import product

# Buffer = (owner, epoch, phase, destination); owner C/G/X (invalid).
# During nonidle phases the source allocation is retained but neither side may write.
INITIAL = (False, (('C', 0, 'idle', '-'),) * 2)
EVENTS = [('loss',)]
for i in range(2):
    EVENTS += [(k, i) for k in ('prepare', 'enqueue', 'ambiguous', 'abort', 'reconcile')]
    EVENTS += [(k, i, j, e) for k, j, e in product(('fence', 'commit', 'fail'), range(2), (1, 2))]


def step(s, e, fault=None):
    lost, slots = s
    kind = e[0]
    if kind == 'loss':
        if lost:
            return None
        return True, tuple(('X', ep, ph, dst) if o == 'G' and ph == 'idle' else (o, ep, ph, dst)
                           for o, ep, ph, dst in slots)
    i = e[1]
    o, ep, ph, dst = slots[i]
    if kind == 'prepare':
        if lost or o == 'X' or ep == 2 or ph != 'idle':
            return None
        if any(x[2] != 'idle' for x in slots) and fault != 'overbook':
            return None
        y = (o, ep + 1, 'prepared', 'G' if o == 'C' else 'C')
    elif kind in ('enqueue', 'ambiguous'):
        if ph != 'prepared' or lost:
            return None
        y = (o, ep, 'pending' if kind == 'enqueue' else 'unknown', dst)
    elif kind == 'reconcile':
        if ph != 'unknown':
            return None
        y = (o, ep, 'pending', dst)
    elif kind == 'abort':
        if ph != 'prepared' and not (fault == 'ambiguous-abort' and ph == 'unknown'):
            return None
        y = ('X' if lost and o == 'G' else o, ep, 'idle', '-')
    else:
        _, _, actor, epoch = e
        if actor != i and fault != 'wrong-buffer':
            return None
        if epoch != ep and fault != 'stale-epoch':
            return None
        if kind == 'fence':
            if ph not in ('pending', 'unknown'):
                return None
            y = (o, ep, 'fenced', dst)
        else:
            if ph != 'fenced' and not (fault == 'early-commit' and ph == 'pending'):
                return None
            if kind == 'commit' and (not lost or fault == 'loss-publish'):
                y = (dst, ep, 'idle', '-')
            else:
                y = ('X' if lost and o == 'G' else o, ep, 'idle', '-')
    return lost, tuple(y if j == i else x for j, x in enumerate(slots))


def check(s, e, t):
    lost, slots = s
    nl, after = t
    assert sum(x[2] != 'idle' for x in after) <= 1, 'DMA capacity'
    for o, ep, ph, dst in after:
        assert 0 <= ep <= 2
        assert (ph == 'idle') == (dst == '-'), 'reservation lifetime'
        if ph != 'idle':
            assert o in ('C', 'G') and dst in ('C', 'G') and o != dst, 'distinct allocations'
        if nl and ph == 'idle':
            assert o != 'G', 'lost device writable'
    if e[0] == 'loss':
        assert nl
        for x, y in zip(slots, after):
            if x[2] != 'idle':
                assert x == y, 'loss releases outstanding allocation'
        return
    i = e[1]
    x, y = slots[i], after[i]
    assert after[1-i] == slots[1-i], 'sibling mutation'
    assert nl == lost
    kind = e[0]
    if kind == 'prepare':
        assert y[1] == x[1] + 1 and y[0] == x[0], 'identity allocation'
    else:
        assert y[1] == x[1], 'unexpected epoch change'
    if kind in ('fence', 'commit', 'fail'):
        assert e[2] == i, 'wrong buffer ticket'
        assert e[3] == x[1], 'stale epoch ticket'
    if kind in ('commit', 'fail'):
        assert x[2] == 'fenced', 'release before physical fence'
    if kind == 'abort':
        assert x[2] == 'prepared', 'ambiguous enqueue cannot abort'
    if kind == 'commit':
        if not lost:
            assert y[0] == x[3], 'destination publication'
        else:
            assert y[0] == ('X' if x[0] == 'G' else x[0]), 'publication after loss'
    elif kind not in ('abort', 'fail'):
        assert y[0] == x[0], 'authority changes before commit'


def explore(fault=None):
    queue = deque([INITIAL]); seen = {INITIAL}
    transitions = rejected = commits = roundtrips = 0
    while queue:
        s = queue.popleft()
        for e in EVENTS:
            t = step(s, e, fault)
            if t is None:
                rejected += 1
                continue
            try:
                check(s, e, t)
            except AssertionError as err:
                return {'counterexample': str(err), 'event': e, 'state': s}
            transitions += 1
            if e[0] == 'commit' and not s[0]:
                commits += 1
                if t[1][e[1]][:2] == ('C', 2):
                    roundtrips += 1
            if t not in seen:
                seen.add(t); queue.append(t)
    return dict(states=len(seen), transitions=transitions, rejected=rejected,
                commits=commits, roundtrips=roundtrips)


if __name__ == '__main__':
    import json
    result = explore()
    assert 'counterexample' not in result and result['roundtrips']
    mutations = {}
    for f in ('overbook', 'ambiguous-abort', 'wrong-buffer', 'stale-epoch', 'early-commit', 'loss-publish'):
        m = explore(f)
        assert 'counterexample' in m, f'mutation escaped: {f}'
        mutations[f] = m['counterexample']
    print(json.dumps({'scope': 'BOUNDED_MODEL_ONLY', 'baseline': result, 'mutations': mutations}, indent=2))
