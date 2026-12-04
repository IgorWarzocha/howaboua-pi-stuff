# Pi Google API Provider

Use Gemini 4 Hydrogen, Neon or Carbon through Google's Interactions API. Pi's mid-conversation system messages become native developer updates on user turns.

From the monorepo root, using Pi’s saved Google API key or `GEMINI_API_KEY`:

```sh
bun run --cwd packages/pi-google-api-provider build
./node_modules/.bin/pi -e ./packages/pi-google-api-provider/dist/index.js \
  --model google/gemini-4-hydrogen
```

Select models under Pi’s usual `google` provider. Hydrogen, Neon and Carbon use Interactions on the standard AI Studio endpoint. Other Google models and custom endpoints keep using Pi’s normal API. There is no second provider to choose or sign into. Vertex AI is unchanged.

Requires Pi 1.8 or newer. Interactions requests replay the active transcript with `store: false`.

## View media

On an Interactions model, ask Gemini to inspect a local image, audio recording or video. `view_media` sends the original file to Google in the tool result. It takes one path and accepts files up to 16 MiB. With Pi Codex Conversion active, `tools.view_media` replaces `view_image` in Code Mode while that model is selected.

Media bytes stay in a bounded session cache rather than Pi's session log. Gemini can refer back to retained media. If a file is evicted or the session reloads, ask it to open the file again.

## Google Search

Search starts off in every session. In interactive Pi, run `/google-search on` to let Gemini search when it needs to, or `/google-search off` to disable it. Run `/google-search` to check. Sources and Google Search Suggestions appear above the editor. Links are not saved in chat history.

[Google bills for executed searches](https://aistudio.google.com/docs/google-search#pricing). Enabling the tool can add input tokens even when Gemini doesn't search. Google [retains grounding data for 30 days](https://aistudio.google.com/docs/terms#grounding-with-google-search), even with `store: false`.

## SDK callers

Explicit Google `thinking` options use GenerateContent, including on Hydrogen, Neon and Carbon. Pi 1.8 sends both full-stream and simple-stream calls through the same extension hook. On the GenerateContent route, a raw SDK call that omits thinking options gets Pi’s simple-stream thinking default rather than Google’s server default. Ordinary Pi chat already uses the simple-stream path.

See [NOTICE](NOTICE) for upstream attribution.
