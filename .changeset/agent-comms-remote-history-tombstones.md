---
"@howaboua/pi-agent-comms": patch
---

- Remove the `help` action from Notes, History and Board; use empty calls to discover actions and args.
- Restore explicit checkpoint maintenance at substantive milestones and task switches.
- Clarify history action boundaries.
- Fix remote history reads for saved sessions containing pruned entries or other custom entries without a payload.
- Fix remote history reads that exceeded the 7 MiB response limit when used with an updated Shepherdr. Very large sessions still need to be opened on their own machine.
