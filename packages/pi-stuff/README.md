# @howaboua/pi-stuff

The general-purpose bundle: the extensions from `@howaboua/pi-extensions`, pi-ask's prompt workflows, and the skills from `@howaboua/pi-skills`.

## Install

```bash
pi install npm:@howaboua/pi-stuff
```

This installs:

- extensions: `pi-ask`, `pi-better-skills-tool`, `pi-cache-hit-predictor`, `pi-github-watch`, `pi-gpt-switcher`, `pi-reactions`, `pi-shepherdr`, `pi-suggestions`, `pi-unicode-charts`, and `pi-live-voice`
- skills: `agents-md`, `communication`, `non-code-review`, `skill-creator`, `writing`, `codebase-hygiene`, `code-review`, `project-reference-research`, `repository-delivery`, `scratchpad`, `agent-session-diagnostics`, `agent-tool-design`, `extension-design`, `harness-checklist`, `instruction-calibration`, `prompt-caching`, and `chrome-cdp`

Shepherdr requires Herdr Core and Pi running in a Core terminal. See the [Shepherdr installation guide](https://github.com/IgorWarzocha/howaboua-agent-stuff/tree/main/packages/pi-shepherdr#install).

`pi-browser`, `pi-codex-conversion`, `pi-codex-web-run`, `pi-codex-imagegen`, `pi-subdir-agents`, and `omarchy-help` are intentionally separate installs. These packages cover logged-in browser access, Codex integration, nested agent guidance, and workstation-specific support.

`pi-agent-comms`, `pi-chatgpt-sites`, `pi-codex-guardian`, `pi-observatory` and `pi-sandbox` are also separate installs. They provide notes and boards, Sites management, tool approval reviews, session dashboards, and local VMs with app previews.

`pi-pet` is a standalone install: `pi install npm:@howaboua/pi-pet`. `pi-live-voice` replaces the retired `pi-gippity-control` and `pi-grok-realtime` packages.

Install `@howaboua/pi-extensions`, `@howaboua/pi-skills`, or an individual package when you want a smaller setup.
