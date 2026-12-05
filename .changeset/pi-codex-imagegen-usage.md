---
"@howaboua/pi-codex-imagegen": patch
---

In Code and Notebook Mode, replace `tools.image_gen__imagegen` with `tools.imagegen`. The ordinary Pi tool name is unchanged.

Image generation and edits now contribute reported tokens to Pi session totals, including calls from Code and Notebook Mode. OpenAI API access estimates image costs from the published text and image token rates. Codex costs and separate SVG authoring costs are not estimated.
