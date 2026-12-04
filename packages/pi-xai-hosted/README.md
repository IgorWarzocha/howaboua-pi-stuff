# Grok hosted tools for Pi

Use web search, page browsing and image generation on the current Grok response. This extension uses Pi's built-in xAI subscription login. It does not register a second provider, launch a helper chat or change API-key requests.

From the monorepo root, after signing in to xAI through Pi:

```sh
bun run --cwd packages/pi-xai-hosted build
./node_modules/.bin/pi -e ./packages/pi-xai-hosted/dist/index.js --model xai/grok-4.7
```

With the extension loaded, Grok can browse pages, inspect images it finds there and generate new images. To inspect video in X posts, run `/xai-tools web video image`. xAI provides video understanding through X search, so enabling `video` also lets Grok search X posts and inspect their images. It does not enable arbitrary video URLs or local video files.

Run `/xai-tools` to see the current selection. Arguments replace it: `/xai-tools web` offers only web browsing and image understanding; `/xai-tools off` stops adding hosted tools. A new session starts with `web image`. The command leaves other extensions’ tools alone.

Generated JPEGs are saved under `xai-hosted-images/` in Pi’s agent directory. The conversation keeps the file paths and citation URLs, not the image bytes.

Availability and charges depend on xAI and the account. If xAI rejects a tool, select a smaller set and retry. There is no automatic retry through a paid API key or a separate image endpoint.
