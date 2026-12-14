# Case Realtime broker

The broker is the only server component required by Case. The legacy Hub and Python workers are no longer used. This broker can be deployed as a Cloudflare Worker; removing the legacy workers does not make the app backend-free.

- `POST /session`: exchanges an Android WebRTC SDP offer for an OpenAI Live SDP answer. Audio and data-channel traffic then flow directly between the phone and OpenAI.
- `POST /chat`: sends bounded text history and an optional local JPEG/PNG image (up to 5 MiB) to the OpenAI Responses API.
- `POST /speech`: streams MP3 read-aloud audio from the OpenAI speech API.

All endpoints require `Authorization: Bearer <CASE_REALTIME_TOKEN>`. No Hub process, worker fleet, provider CLI, database, or polling service is needed.

## Configuration

Required secrets:

- `OPENAI_API_KEY`: OpenAI project key; server-side only.
- `CASE_REALTIME_TOKEN`: separate credential shared with the Case app.

Store both secrets only in the Worker secret store. Generate an independent random token with at least 32 bytes of entropy, for example using `openssl rand -hex 32`. Configure request rate limits on the broker and spending alerts on your provider account before use. Use a Worker name you control in wrangler.jsonc.

Optional configuration:

- `OPENAI_LIVE_MODEL` (default `gpt-live-1`)
- `OPENAI_LIVE_VOICE` (default `marin`)
- `OPENAI_LIVE_INSTRUCTIONS`
- `OPENAI_TEXT_MODEL` (default `gpt-5.4-mini`)
- `OPENAI_TEXT_INSTRUCTIONS`
- `OPENAI_TTS_MODEL` (default `gpt-4o-mini-tts`)

## Deploy

From this directory, authenticate Wrangler with your Cloudflare account and set the secrets interactively:

```bash
pnpm dlx wrangler secret put OPENAI_API_KEY
pnpm dlx wrangler secret put CASE_REALTIME_TOKEN
pnpm dlx wrangler deploy
```

Use the HTTPS deployment URL in the Android build environment:

```dotenv
EXPO_PUBLIC_CASE_REALTIME_URL=https://your-realtime-broker.example
```

Never set `OPENAI_API_KEY` in Android's environment or Expo configuration. Rebuild after changing the URL. Enter the broker token on the phone after device authentication. Rotate it if disclosed. Deploy the updated broker before using this app version so image chat and `/speech` are available.

Run `pnpm test` for isolated broker tests; these mock OpenAI and do not make paid API calls or start a server.

The APIs follow official OpenAI documentation for [Live sessions](https://developers.openai.com/api/reference/resources/live/methods/create), [image inputs](https://developers.openai.com/api/docs/guides/images-vision), and [speech](https://developers.openai.com/api/reference/resources/audio/subresources/speech/methods/create). Existing model defaults remain configurable.
