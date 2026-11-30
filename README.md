# Howaboua Agent Stuff

Tools and skills for working with coding agents, from Pi extensions to Herdr apps and Cursor plugins. Pick what fits your setup. Revolutionary stuff. A table.

## Pi

Extensions and skills for longer, more useful Pi sessions. Install a general-purpose bundle or choose individual packages for voice, browser control, agent coordination, sandboxes and more.

| Extension                                                | What it adds                                                              |
| -------------------------------------------------------- | ------------------------------------------------------------------------- |
| [Pi Codex Conversion](./packages/pi-codex-conversion)    | Codex-shaped tools and prompt handling for GPT/Codex models               |
| [Pi Codex Provider](./packages/pi-codex-provider)        | Codex transport, native compaction and OpenAI controls                    |
| [Better Skills Tool](./packages/pi-better-skills-tool)   | Progressive discovery of skills and their references                      |
| [Unicode Charts](./packages/pi-unicode-charts)           | Terminal-native charts in Pi conversations                                |
| [Cache Hit Predictor](./packages/pi-cache-hit-predictor) | Estimated prompt-cache reuse when switching models or reasoning levels    |
| [Pi Browser](./packages/pi-browser)                      | Control a logged-in browser locally or over SSH                           |
| [Shepherdr](./packages/pi-shepherdr)                     | Coordinate Pi agents across a Herdr fleet                                 |
| [Agent Comms](./packages/pi-agent-comms)                 | Session notes, context rollover and shared agent boards                   |
| [Pi Ask](./packages/pi-ask)                              | Interactive questions, decisions and human handoffs                       |
| [Pi Live Voice](./packages/pi-live-voice)                          | Realtime voice (OpenAI and Grok), dictation and LAN remote control for Pi |
| [Pi Sandbox](./packages/pi-sandbox)                      | Persistent local VMs and app previews                                     |

[Browse the Pi packages and installation options](./docs/pi.md). Pi packages run with your local permissions, so read the source before installing them.

## MCP

These tools run without a Pi session.

| Tool                               | What it does                                                                          |
| ---------------------------------- | ------------------------------------------------------------------------------------- |
| [Agent Comms](./mcp/comms/server)  | Always-on Board + Notes server, setup wizard, MCP/HTTP/CLI surfaces, harness hooks and Web UI |
| [Comms Viewer](./mcp/comms/viewer) | Browse and manage a Comms HTTP server in the terminal                                         |
| [Better Skills](./mcp/skills)      | Search and read local skills and their references over MCP or the command line        |

## Herdr

Apps that run alongside Herdr. Each README covers requirements, installation and everyday use.

| App                                       | What it does                                                                 |
| ----------------------------------------- | ---------------------------------------------------------------------------- |
| [Herdr Proactive](./apps/herdr-proactive) | Schedule agent tasks or let an agent check in on your work                   |
| [Herdr State](./apps/herdr-state)         | Save Herdr layouts and agent conversations, then restore them after a reboot |
| [Herdr Voice](./apps/herdr-voice)         | Use this computer's microphone and speakers with local or remote Pi sessions |

## Cursor

[h-stack](./plugins/h-stack) provides portable skills for code, agent harnesses and writing, plus a command to tune a repository's voice. Its README explains how to try it locally and the status of its Marketplace listing.

[h-pi-stuff-stack](./plugins/h-pi-stuff-stack) contains repository-specific skills for agents working on this project. It is not listed in the public Marketplace.

## Build an integration

The [extension API guide](./docs/extension-apis.md) covers Pi Board and Notes integrations, PCC tool and context APIs, voice tools and browser miniapps.

[How we test changes in a sandbox](./docs/e2e-sandboxing-test-procedure/) explains our reviewer workflow, model and provider comparisons, and headless application checks.

## Changelog and licence

See the [monorepo changelog](./CHANGELOG.md) or the changelog beside each package. Individual packages include their own licence files and are MIT-licensed unless noted in the package directory.

[![Star history](https://api.star-history.com/svg?repos=IgorWarzocha/howaboua-agent-stuff&type=Date)](https://star-history.com/#IgorWarzocha/howaboua-agent-stuff&Date)
