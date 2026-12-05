# @howaboua/pi-extensions

The general-purpose extension bundle from this repository.

## Install

```bash
pi install npm:@howaboua/pi-extensions
```

## Included extensions

- `pi-ask` — interactive decisions, review triage, human handoffs, and optional `/fold` and `/grill` prompts
- `pi-better-skills-tool` — progressive skill discovery in normal Pi, Code Mode, and Notebook Mode
- `pi-cache-hit-predictor` — inline prompt-cache hit predictions when switching models or reasoning levels
- `pi-github-watch`: opt-in notifications for GitHub issue and pull request comments
- `pi-gpt-switcher`: `/sol`, `/terra`, `/luna` and `/astra` shortcuts for Codex models with configurable reasoning defaults
- `pi-reactions` — configurable reactions to Pi replies
- `pi-shepherdr` — Herdr-native multi-agent orchestration
- `pi-suggestions`: opt-in next-prompt drafts
- `pi-unicode-charts` — terminal-native Unicode charts for Pi Markdown
- `pi-live-voice` — unified realtime voice (OpenAI and Grok), dictation, custom voice tools, and LAN remote control for Pi

Shepherdr requires Herdr Core and Pi running in a Core terminal. See the [Shepherdr installation guide](https://github.com/IgorWarzocha/howaboua-agent-stuff/tree/main/packages/pi-shepherdr#install).

`pi-browser`, `pi-codex-conversion`, `pi-codex-web-run`, `pi-codex-imagegen`, and `pi-subdir-agents` are not included. Install them separately for logged-in browser access, Codex integration, or nested agent guidance.

`pi-agent-comms`, `pi-chatgpt-sites`, `pi-codex-guardian`, `pi-observatory` and `pi-sandbox` are also separate installs. They provide notes and boards, Sites management, tool approval reviews, session dashboards, and local VMs with app previews.

`pi-pet` is a standalone install: `pi install npm:@howaboua/pi-pet`. `pi-live-voice` replaces the retired `pi-gippity-control` and `pi-grok-realtime` packages.

Installing this bundle loads every extension above. Install individual packages instead if you only want part of the set.
