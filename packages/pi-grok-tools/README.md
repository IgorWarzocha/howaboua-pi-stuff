# Pi Grok Tools

Use web search, page browsing and image generation on the current Grok response. This extension uses Pi's built-in xAI subscription login. It does not register a second provider, launch a helper chat or change API-key requests.

Install the extension, sign in to xAI through Pi, and select a Grok model:

```sh
pi install npm:@howaboua/pi-grok-tools
pi --model xai/grok-4.7
```

With the extension loaded, Grok can browse the web, inspect images it finds on pages, and generate new images. No command is needed.

Generated JPEGs are saved under `xai-hosted-images/` in Pi’s agent directory. The conversation keeps the file paths and citation URLs, not the image bytes.

Availability and charges depend on xAI and the account. There is no automatic retry through a paid API key or a separate image endpoint.
