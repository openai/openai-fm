# OpenAI.fm

[![MIT License](https://img.shields.io/badge/License-MIT-green.svg)](LICENSE)
![NextJS](https://img.shields.io/badge/Built_with-NextJS-blue)
![OpenAI API](https://img.shields.io/badge/Powered_by-OpenAI_API-orange)

[OpenAI.fm](https://openai.fm) is a Next.js demo for trying voices and speaking styles, downloading audio, and exporting code examples.

This version uses [the Realtime API](https://developers.openai.com/api/docs/guides/realtime) with `gpt-realtime-2.1-mini`. The [previous Speech model is scheduled to shut down on January 6, 2027](https://developers.openai.com/api/docs/deprecations#2026-10-01-text-to-speech-models). The replacement requires a new API integration.

## How it works

- The browser posts a script, voice and optional direction to the local Next.js server. Both text fields accept up to 1,000 UTF-16 code units. The server connects through the official OpenAI Node SDK’s `OpenAIRealtimeWS` client. The SDK uses `ws` for the WebSocket transport. No microphone or database is required.
- The server sets the session voice and waits for Realtime to confirm it before requesting one reading with the same voice. It returns a mono 24 kHz WAV once generation finishes. The 60-second deadline includes voice setup. Recordings are limited to 4 MB of PCM audio. Try a shorter script if a recording fails.
- Play and Download reuse one recording in the current tab. Editing the script, voice or direction discards it. Cancelling Play or Download leaves the other action running. Cancelling both stops the request. A cancelled request can still incur charges.
- Realtime is conversational and may change words or respond to instructions in the script. Review every recording and disclose that the voice is AI-generated when sharing it.
- Shared links using Fable, Nova or Onyx open with Coral and a notice. Stored links are unchanged.

## Code examples

In code view, pick Python, TypeScript, C# (.NET), Java, Go, or Ruby to use an official OpenAI SDK. Choose cURL to call the running OpenAI.fm server’s `/api/generate` endpoint. The server handles the Realtime connection and keeps the API key. Each example writes `speech.wav`.

Use Copy beside the language picker or in the footer to copy the full example. The editor and both buttons use the same [runnable source files](examples/README.md). The app inserts the selected voice, script, and direction using the server’s request builder. See the [setup commands and SDK references](examples/README.md) to run or verify each example.

## How to run

This app requires Node.js 26.x and npm. If you use nvm, run `nvm install` in the repository to install and select the version in `.nvmrc`. You can explore voices, edit presets, and view code without credentials.
Play and Download require a server-side [OpenAI API key](https://platform.openai.com/api-keys) with access to the model and incur API usage.

1. Clone the repository and enter the project directory.

   ```bash
   git clone https://github.com/openai/openai-fm.git
   cd openai-fm
   ```

2. Install the versions recorded in the lockfile.

   ```bash
   npm ci
   ```

3. To generate audio, export `OPENAI_API_KEY` in your shell or add it to an ignored `.env.local` file in the project root. See [.env.example](.env.example). Restart the server after changing environment variables.

   The Node SDK honors `OPENAI_BASE_URL`. Leave it unset to connect directly to OpenAI. Only set it for a trusted Realtime endpoint that can receive your API key and scripts.

4. Start the local server and open [http://localhost:3000](http://localhost:3000).

   ```bash
   npm run dev -- --hostname 127.0.0.1
   ```

   The sample accepts generation and share requests on `localhost`, `127.0.0.1`
   and `[::1]` at the server port. For another hostname or a TLS proxy, set
   `FM_PUBLIC_ORIGIN` to the exact browser origin (for example,
   `https://demo.example.com:8443`) without a path or trailing slash. This
   replaces the loopback defaults. Preserve the public `Host` at the proxy.
   Require authentication and spending controls before exposing a server
   with credentials. Origin checks alone do not authenticate clients.

5. **(Optional) Enable short share links**

   Without database storage, Share builds a link in the browser without
   sending the script to the server. The script, vibe, and voice follow `#`
   in the URL. Anyone with the link can read them.

   For shorter links, set `POSTGRES_URL` in `.env.local` to
   [Neon's pooled connection string](https://neon.com/docs/connect/connection-pooling#how-to-use-connection-pooling)
   (look for `-pooler` in the hostname) and restart the server.
   The app uses `@neondatabase/serverless` to send SQL over HTTP. Other providers
   must support Neon's HTTP API. Existing Neon short links use the same table
   and `POSTGRES_URL` setting.

   Run this SQL once in the database specified by `POSTGRES_URL`. The app
   reads and writes this table but does not create it.

   ```sql
   CREATE TABLE IF NOT EXISTS shares (
       id uuid PRIMARY KEY,
       input text NOT NULL,
       prompt text NOT NULL,
       voice text NOT NULL
   );
   ```

Operators of a public demo can opt in to [hosted usage controls](src/hosted/README.md). The local setup above does not require them.

## Local checks

Stop the development server before running these checks. The tests use no API keys or database credentials.

The project uses TypeScript and ECMAScript modules (ESM). Node.js 26 runs the unit tests directly. Use explicit `.ts` extensions in imports that Node resolves and `import type` for type-only imports.

`npm run lint` runs Biome with the recommended React and Next.js rules. Warnings fail the check. Use `npm run lint -- --write` to apply safe fixes. `npm run typecheck` checks the app and tests with TypeScript 7.

```bash
npm ci
npm run lint
npm run typecheck
npm test
npm run build
npx playwright install --only-shell chromium
npm run test:e2e
```

JetBrains Mono is served locally through Fontsource under the [SIL Open Font License](public/licenses/jetbrains-mono.txt). To check the production build locally, run `npm start -- --hostname 127.0.0.1`.

> [!NOTE]
> A publicly reachable server lets other people generate audio using your API key. Protect it with authentication, rate limits, and spending controls before deploying.

## Continuous integration and delivery

[GitHub Actions](.github/workflows/ci.yml) checks every pull request, pushes to `main` and manual runs on Linux x64 with Node.js 26. It runs `npm audit --audit-level=high` after installation. After lint, type checking and unit tests, it installs Chromium and runs `npm run package`. This command builds a Next.js standalone server, includes browser assets and runs the Playwright tests against a fresh extraction. To reproduce this step on Linux, use a clean checkout with Bash, tar, sha256sum and Chromium installed through Playwright. Run it in place of `npm run build` and `npm run test:e2e` above.

A successful push to `main` saves an archive and SHA-256 checksum in GitHub Actions for 14 days. The artifact name includes the commit SHA and run attempt. Pull requests and manual checks skip the server archive. Each successful browser run saves the hosted quota screenshot for seven days.

Only pushes to `main` in `openai/openai-fm` can run the [production job](src/hosted/README.md#release-from-main) after the build passes. That job uses the protected production environment to stage, verify and promote the release automatically, then checks both live domains. The build job and pull request checks have no deployment credentials.

To try a trusted build, download the artifact for the desired commit, unzip it and run these commands from the extracted directory on Linux x64 with Node.js 26.

```bash
sha256sum -c openai-fm.tar.gz.sha256
mkdir openai-fm-server
tar -xzf openai-fm.tar.gz -C openai-fm-server
cd openai-fm-server
HOSTNAME=127.0.0.1 PORT=3000 node server.js
```

Provide any credentials through the server environment at runtime. To switch back to a previous build, verify its checksum, extract it to its own directory and restart that version with the same runtime configuration.

## Contributors

### OpenAI team

- [Tyler Smith](https://github.com/tylersmith-openai)
- [Karolis Kosas](https://github.com/karoliskosas)
- [Justin Jay Wang](https://github.com/justinjaywang)
- [Bobby Stocker](https://github.com/stocker-openai)
- [Jeff Harris](https://github.com/jeffsharris)
- [Romain Huet](https://github.com/romainhuet)
- [David Weedon](https://github.com/weedon-openai)
- [Iaroslav Tverdokhlib](https://github.com/itv-openai)
- [Adam Walker](https://github.com/awalker-openai)
- [Edwin Arbus](https://x.com/edwinarbus)
- [Katia Gil Guzman](https://github.com/katia-openai)

### Contributing

You are welcome to open issues or submit PRs to improve this app, however, please note that we may not review all suggestions.

## License

This project is licensed under the MIT License. See the LICENSE file for details.
