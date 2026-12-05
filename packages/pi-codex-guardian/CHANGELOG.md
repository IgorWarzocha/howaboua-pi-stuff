# @howaboua/pi-codex-guardian

## 0.0.3

- Count Guardian review tokens in Pi's session totals, including usage reported for unusable reviews. Do not estimate reviewer costs from the chat model's rates.

## 0.0.2

- Removed custom changelog suppression. Update notices now follow Pi's `collapseChangelog` setting.
- Clarified when action reviews must deny execution.

Fixed duplicate Guardian reviews of nested PCC tool calls. Custom Code tools still use PCC preflight.

## 0.0.1

- Initial release of Codex Guardian approval reviews for Pi.
  - Select exact tools and optional argument regexes for AI review or local blocking in native Pi, Code Mode and Notebook Mode. Global and trusted project rules combine. No rules are configured by default.
  - AI reviews use the active ChatGPT-backed Codex session. Denials and review failures block execution. Local blocking needs no model request.
  - Use `/guardian` to inspect status, enable or disable protection, and reload rules.

  Installed separately from the extension bundles. Review requests are not confirmed to be free.
