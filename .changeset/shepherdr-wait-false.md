---
"@howaboua/pi-shepherdr": patch
---

- Remove the `help` action; use `agents()` or `{}` to discover actions and args.
- Accept `wait: false` when delegating a task without waiting for its result.
- Clarify missing action recovery.
- Show why an agent request failed instead of marking it done.
- Fix remote saved-history reads that exceeded the 7 MiB response limit. Requires an updated Agent Comms.
- Update spawned-agent Board thread checks and task prompts to the `read` action.
