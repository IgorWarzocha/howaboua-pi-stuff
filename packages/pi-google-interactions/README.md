# Gemini Interactions for Pi

Use Gemini 4 Hydrogen, Neon or Carbon through Google's Interactions API. Pi's mid-conversation system messages become native developer updates on user turns.

From the monorepo root, with `GEMINI_API_KEY` set:

```sh
bun run --cwd packages/pi-google-interactions build
./node_modules/.bin/pi -e ./packages/pi-google-interactions/dist/index.js \
  --model google-interactions/gemini-4-hydrogen
```

The provider requires Pi 1.8 or newer and does not replace the built-in `google` provider or reuse its saved credentials. It replays the active transcript with `store: false`.

## View media

Ask Gemini to inspect a local image, audio recording or video. `view_media` sends the original file to Google in the tool result. It takes one path and accepts files up to 16 MiB. With Pi Codex Conversion active, the tool is available as `tools.view_media` inside Code Mode and replaces `view_image` while this provider is selected.

Media bytes stay in a bounded session cache rather than Pi's session log. Gemini can refer back to retained media. If a file is evicted or the session reloads, ask it to open the file again.

## Google Search

Search starts off in every session. In interactive Pi, run `/google-search on` to let Gemini search when it needs to, or `/google-search off` to disable it. Run `/google-search` to check. Sources and Google Search Suggestions appear above the editor. Links are not saved in chat history.

[Google bills for executed searches](https://aistudio.google.com/docs/google-search#pricing). Enabling the tool can add input tokens even when Gemini doesn't search. Google [retains grounding data for 30 days](https://aistudio.google.com/docs/terms#grounding-with-google-search), even with `store: false`.

See [NOTICE](NOTICE) for upstream attribution.
