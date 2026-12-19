"""Independent bounded reference model, not production Atto runtime code."""
from collections import deque
from dataclasses import dataclass, replace
from itertools import product

# Domain: 0 active, 1 retiring, 2 retired. Scopes: 0 active, 1 cancelling, 2 exited.
# Tokens 1..3 are monotonically allocated; tuple entries encode (scope, owner).
@dataclass(frozen=True)
class State:
    phase: int = 0
    scopes: tuple = (0, 0)
    issued: int = 0
    leases: tuple = (None, None, None)
    closed: tuple = (False, False)

ACTIONS = ([('cancel', s) for s in range(2)] + [('exit', s) for s in range(2)]
           + [('acquire', s, o) for s,o in product(range(2), repeat=2)]
           + [('release', s, t) for s,t in product(range(2), range(3))]
           + [('begin',), ('finish',)])

def step(x, action, mutant=''):
    op, *args = action
    if op == 'cancel':
        s, = args
        if x.scopes[s] != 0: return x, False
        scopes = list(x.scopes); scopes[s] = 1
        leases = x.leases
        if mutant == 'cancel_drops_pins':
            leases = tuple(None if l is not None and l[0] == s else l for l in leases)
        return replace(x, scopes=tuple(scopes), leases=leases), True
    if op == 'exit':
        s, = args
        if x.scopes[s] == 2 or (mutant != 'exit_with_pins' and any(l is not None and l[0] == s for l in x.leases)): return x, False
        scopes = list(x.scopes); scopes[s] = 2
        return replace(x, scopes=tuple(scopes)), True
    if op == 'acquire':
        s,o = args
        if x.phase != 0 or x.closed[o] or x.issued == 3 or (x.scopes[s] != 0 and not (mutant == 'cancel_allows_acquire' and x.scopes[s] == 1)): return x, False
        leases = list(x.leases); leases[x.issued] = (s,o)
        return replace(x, issued=x.issued+1, leases=tuple(leases)), True
    if op == 'release':
        s,t = args
        record = x.leases[t]
        if record is None:
            if mutant != 'stale_consumes_live': return x, False
            t = next((i for i,l in enumerate(x.leases) if l is not None and l[0] == s), -1)
            if t == -1: return x, False
            record = x.leases[t]
        if record[0] != s and mutant != 'foreign_release': return x, False
        leases = list(x.leases); leases[t] = None
        return replace(x, leases=tuple(leases)), True
    if op == 'begin':
        return (replace(x, phase=1), True) if x.phase == 0 else (x, False)
    if op == 'finish':
        if x.phase != 1: return x, False
        if x.scopes != (2,2) or any(l is not None for l in x.leases):
            if mutant == 'partial_retirement': return replace(x, closed=(True,False)), False
            if mutant != 'retire_while_pinned': return x, False
        return replace(x, phase=2, closed=(True,True)), True
    raise AssertionError(action)

def violation(x, a, y, accepted):
    op, *args = a
    if not accepted and x != y: return 'denial mutated state'
    if y.issued < x.issued or y.issued > 3: return 'nonmonotone token issuer'
    for i,l in enumerate(y.leases):
        if l is not None and (i >= y.issued or y.scopes[l[0]] == 2 or y.closed[l[1]]): return 'live lease lost its scope or owner'
    if y.phase == 2 and (y.scopes != (2,2) or any(l is not None for l in y.leases) or y.closed != (True,True)): return 'premature retirement'
    if any(old and not new for old,new in zip(x.closed,y.closed)): return 'owner reopened'
    if op == 'cancel' and x.leases != y.leases: return 'cancellation silently consumed pins'
    if op == 'acquire' and accepted and (x.scopes[args[0]] != 0 or x.phase != 0): return 'admitted after cancellation/retirement'
    if op == 'release' and accepted:
        s,t = args
        if x.leases[t] is None or x.leases[t][0] != s: return 'foreign/stale release accepted'
        if any(x.leases[i] != y.leases[i] for i in range(3) if i != t): return 'release changed unrelated record'
    return None

def explore(mutant=''):
    initial = State(); queue = deque([initial]); prev = {initial: None}; checks = 0; accepted_count = 0; cleanup = 0; completed = 0
    while queue:
        x = queue.popleft()
        for a in ACTIONS:
            y, ok = step(x,a,mutant); checks += 1; accepted_count += ok
            v = violation(x,a,y,ok)
            if v:
                path = [a]; p = x
                while prev[p] is not None:
                    p, action = prev[p]; path.append(action)
                return {'violation':v,'trace':list(reversed(path)),'checks':checks}
            if ok and a[0]=='release' and x.scopes[a[1]] == 1: cleanup += 1
            if ok and a[0]=='finish': completed += 1
            if y not in prev: prev[y]=(x,a); queue.append(y)
    return {'states':len(prev),'checks':checks,'accepted':accepted_count,'cancel_cleanup_transitions':cleanup,'retirement_transitions':completed,'violations':0}

if __name__ == '__main__':
    import json
    baseline=explore(); assert baseline['violations']==0 and baseline['cancel_cleanup_transitions'] and baseline['retirement_transitions']
    print(json.dumps({'baseline':baseline},sort_keys=True))
    for m in ('cancel_drops_pins','exit_with_pins','cancel_allows_acquire','stale_consumes_live','foreign_release','partial_retirement','retire_while_pinned'):
        result=explore(m); assert 'violation' in result, m
        print(json.dumps({'mutant':m,**result},sort_keys=True))
