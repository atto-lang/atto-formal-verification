# Bounded mailbox cancellation and generation model

MODEL_ONLY: one mailbox, capacity two, three distinct message IDs per generation, three generations, atomic transitions. All actions for all three generation tickets are explored at every reachable state. No fairness, memory ordering, real concurrent interleavings within an atomic transition, or compiler/runtime refinement is asserted.

The explored safety properties are generation isolation, bounded capacity, unique admission, conservation of admitted messages across pending/delivered/dropped, FIFO dispatch, terminal drain, cancellation admission/dispatch rejection, restart fencing, phase monotonicity, and cleanup postcondition.

Tool-runtime execution of the model function: 387 reachable states, 8127 transition evaluations, 506 state-changing transitions, all nine generation/phase combinations. Five deliberately defective variants produce counterexample traces: no-generation -> stale-generation; late-send -> late-admission; duplicate-send -> duplicate-admission; lost-drop -> conservation; lifo -> fifo. Hosted execution of the committed file is distinct evidence.

All nine backend lanes remain UNQUALIFIED. Each must map its real mailbox and generation representation to this model and execute compiled guest cases, including stale send/cleanup, duplicate identity, cancel with queued messages, FIFO and restart.
