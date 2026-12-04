# Grok hosted tools for Pi

Use web search, page browsing and image generation on the current Grok response. This extension uses Pi's built-in xAI subscription login. It does not register a second provider, launch a helper chat or change API-key requests.

From the monorepo root, after signing in to xAI through Pi:

```sh
bun run --cwd packages/pi-xai-hosted build
./node_modules/.bin/pi -e ./packages/pi-xai-hosted/dist/index.js --model xai/grok-4.7
```

With the extension loaded, Grok can browse the web, inspect images it finds on pages and images or videos in X posts, and generate new images. No command is needed.

Generated JPEGs are saved under `xai-hosted-images/` in Pi’s agent directory. The conversation keeps the file paths and citation URLs, not the image bytes.

Availability and charges depend on xAI and the account. There is no automatic retry through a paid API key or a separate image endpoint.
