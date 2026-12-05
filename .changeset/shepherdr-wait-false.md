---
"@howaboua/pi-shepherdr": patch
---

- Remove the `help` action; use `agents()` or `{}` to discover actions and args.
- Accept `wait: false` when delegating a task without waiting for its result.
- Clarify missing action recovery.
- Show why an agent request failed instead of marking it done.
- Fixed remote agent actions such as `spawn` requiring a manual refresh after Herdr Core reconnects.
- Clarified how to reconnect from the controller Pi session's `/herdr` panel and when to use `hc machine login`.
- Fix remote saved-history reads that exceeded the 7 MiB response limit. Requires an updated Agent Comms.
- Update spawned-agent Board thread checks and task prompts to the `read` action.
- Fresh workers inherit Codex parent linkage and cache affinity with Pi Codex Provider installed without Pi Codex Conversion.
- Fixed `agents` spawning from older worker sessions without a saved `/root` identity.
- Fixed closed workers delaying shared `history` reads between live agents by 30–60 seconds during route discovery.
