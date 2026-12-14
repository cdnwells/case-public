# Case

Case is a personal Android assistant built with Expo and a small Cloudflare Worker. It supports text chat, one JPEG or PNG attachment per message, speech playback and live WebRTC conversations. A native Android build is required.

## Set up a private instance

1. Install Node.js 24 and pnpm 11.20.0. Follow the [broker setup](realtime-broker/README.md) in your own Cloudflare account.
2. In `android/`, copy `.env.production.example` to `.env.local`. Replace the placeholder with your HTTPS broker origin, without a path. This URL is visible to anyone with the app.
3. Run `pnpm install --frozen-lockfile` in `android/`. For a local development build, connect a physical Android phone with USB debugging enabled and run `pnpm android` with the Android SDK installed. For your own distribution, replace the example package IDs in app.json and package.json and configure your own signing and EAS project.
4. After device authentication, confirm the displayed host and enter the separate broker token. The app keeps it in process memory until the process exits. Restart the process to change credentials. Never enter an OpenAI API key in the app.

## Data boundaries

The broker forwards chat content, recent history, selected attachments and speech requests to OpenAI. Live media travels directly to OpenAI after session setup. Device authentication is local. The broker uses a shared credential for one trusted user. Do not distribute that token, publish a configured APK with credentials, or operate this as a public multi-user API. Add individual accounts and quotas for shared deployments.

Voice profiles and explicitly saved recordings are sensitive local data. The Android configuration disables automatic backup. Avoid recording anyone without their consent. Test fixtures are synthetic color swatches.

## Checks

In `android/`, run `pnpm audit`, `pnpm typecheck`, `pnpm test` and `APP_VARIANT=production pnpm exec expo export --platform android`. In `realtime-broker/`, run `pnpm test` for mocked broker tests. These checks do not verify microphone behavior, native modules, authentication on hardware or live provider connectivity.

## Audio buffer settings

The rolling microphone buffer stays on the device and defaults to 15 seconds. `ROLLING_BUFFER_CUSTOMIZATION_SOURCE` identifies the explicit `ROLLING_BUFFER_DURATION_SECONDS` override; only the active duration changes when the user customizes it. Persisted metadata distinguishes `rollingBufferCustomizationSource: "ROLLING_BUFFER_DURATION_SECONDS"` from `rollingBufferDefaultConfigName: "ROLLING_BUFFER_DEFAULT_DURATION_SECONDS"`. The resolved schema uses `rolling_buffer_active_duration_seconds` and the immutable `rolling_buffer_default_duration_seconds`. Deprecated duration aliases cannot be used as manual customization sources. Captured audio is retained only through the explicit approved-audio save flow.
