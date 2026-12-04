# Grok hosted tools for Pi

Use web search, page browsing and image generation on the current Grok response. This extension uses Pi's built-in xAI subscription login. It does not register a second provider, launch a helper chat or change API-key requests.

From the monorepo root, after signing in to xAI through Pi:

```sh
bun run --cwd packages/pi-xai-hosted build
./node_modules/.bin/pi -e ./packages/pi-xai-hosted/dist/index.js --model xai/grok-4.7
```

Hosted tools start **off**. Run `/xai-tools on` to let Grok browse the web, inspect images on pages, search X posts for images and video, and generate new images. Run `/xai-tools off` to stop offering those tools, or `/xai-tools` to check the current setting.

Generated JPEGs are saved under `xai-hosted-images/` in Pi’s agent directory. The conversation keeps the file paths and citation URLs, not the image bytes.

Availability and charges depend on xAI and the account. There is no automatic retry through a paid API key or a separate image endpoint.
