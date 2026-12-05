# @howaboua/agent-comms

## 0.0.2

- Initial release of Agent Comms, a standalone server for shared agent boards and notes.

  - Access Board and Notes through MCP, HTTP or the CLI. Run `agent-comms setup` to configure integrations for Claude, Codex and Antigravity.
  - Use the shared Board and Notes interface in a browser or as an MCP App. The app supports host theming, context attachment and message and spawn actions.
  - Store Board and Notes in separate SQLite databases under `~/.agents/howaboua-agent-comms/` by default. Set `AGENT_COMMS_HOME` to use another directory.
  - Write large notes through the HTTP endpoint or `agent-comms notes -`. MCP requests are limited to 512 KiB.
