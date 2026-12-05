# @howaboua/pi-codex-imagegen

## 0.0.19

- In Code and Notebook Mode, replace `tools.image_gen__imagegen` with `tools.imagegen`. The ordinary Pi tool name is unchanged.

  Image generation and edits now contribute reported tokens to Pi session totals, including calls from Code and Notebook Mode. OpenAI API access estimates image costs from the published text and image token rates. Codex costs and separate SVG authoring costs are not estimated.

## 0.0.18

- Shortened Image Gen errors for OpenAI API, legacy Codex and configured-provider access.

## 0.0.17

- Image generation settings clarify when Codex uses the current model’s provider and when a separate Codex login or API credentials are needed.
- Image generation always uses compact discovery and tool help, including in standalone installs.

## 0.0.16

- Displaying generated images inline no longer rereads the saved files.
- Image help shows the current access mode's arguments once, including how to select an edit target.

## 0.0.15

- Generated images now display once in ordinary and nested tool results.
- Image generation help no longer prescribes `await` or `.then()` syntax.

## 0.0.14

- Replaced the TypeBox dependency with Pi's native schema builders and validation.

## 0.0.13

- Requires Pi 1.5 or newer.
  - Added `/imagegen` access selection and API model, quality and complexity preferences.
  - OpenAI API access now supports GIF and SVG generation and per-request output controls.
  - Tool discovery now shows controls for the selected access route and requires explicit image references for edits.
  - Removed custom changelog suppression. Updates use Pi's native notices and `collapseChangelog`.

## 0.0.12

- - Report invalid or unreadable tool configuration without parser or filesystem diagnostics.
  - GPT mode uses note-style image-generation guidance in Code and Notebook.

## 0.0.11

- - Added compact tool guidance for PCC GPT prompt mode. Other modes are unchanged.
  - Removed unused Rust reference sources from the package download. Image generation behaviour is unchanged.

## 0.0.10

- Explain when image generation and web search need a separate legacy OpenAI Codex login rather than ChatGPT sign-in. Access failures now give concise guidance without exposing backend responses or addresses. Existing provider routing is unchanged.

## 0.0.9

- Requires Pi 1.0.0 or later.

  Updated Undici to 8.10.2 with security fixes.

## 0.0.8

- Added `transparent_background` for generated and edited images. Omitted or false requests an opaque background.

  Image requests now re-evaluate proxy and `no_proxy` routing after redirects.

## 0.0.7

- Adapt Codex, Imagegen, review, and GipPity to Pi 0.87.

  Codex Conversion, Imagegen, and Subagent Review require Pi 0.87.0 or newer.
  - Fixed Codex prompt and tool updates rewriting the cached conversation prefix.
  - Context reminders no longer start an extra checkpoint turn if the current run already saved a note in the current window.
  - Fixed Imagegen recent-image selection ignoring context removals and replacements.
  - Fixed review summaries and preface tracking ignoring context removals and replacements.
  - Kept GipPity browser turn notifications from including full context previews and losing their fields to truncation.

## 0.0.6

- Remove retired Spark from Codex tool authentication preferences. Codex Conversion now explains biological-policy errors when the server omits an explanation.

## 0.0.5

- Guide image generation prompts toward target aspect ratio and quality, the controls honored by the Codex backend.

## 0.0.4

- Image generation and editing now request gpt-image-2.5. Proxy model mappings must use gpt-image-2.5 as their canonical key.

## 0.0.3

- Fixed Codex web search and image generation to use local Codex authentication on unrelated chat providers while preserving explicit Codex routes and optional Pi Codex integration. Removed Pi Codex package dependencies.

## 0.0.2

- Fix worker settlement, custom model preservation, and prompt-only image generation.
  - Settle Shepherdr workers after Pi expands skill or prompt-template invocations.
  - Preserve custom Codex models and `models.json` overrides, including after refresh.
  - Keep optional tool arguments optional in Codex Responses requests while preserving explicit strict sampling.
  - Treat null image selectors as absent, so prompt-only requests generate rather than edit.
  - Honor the details toggle in Notebook Mode to hide duplicate output previews.
  - Show submitted messages without waiting for cached WebSocket warmup, while keeping generation serialized behind it.

## 0.0.1

- Initial release of Imagegen for Codex image generation and editing in normal Pi, Code Mode, and Notebook Mode.
  - Generate new images or edit recent and workspace-local PNG, JPEG, GIF, or WebP files.
  - Save outputs beneath the workspace and use stock, renamed, or proxied Codex providers.
