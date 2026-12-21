# OpenAI.fm

[![MIT License](https://img.shields.io/badge/License-MIT-green.svg)](LICENSE)
![NextJS](https://img.shields.io/badge/Built_with-NextJS-blue)
![OpenAI API](https://img.shields.io/badge/Powered_by-OpenAI_API-orange)

[OpenAI.fm](https://openai.fm) is a Next.js demo for trying voices and speaking styles, downloading audio, and exporting code examples.

> [!WARNING]
> This sample and its exported code use `gpt-4o-mini-tts` on `/v1/audio/speech`.
> The model is [scheduled to shut down on January 6, 2027](https://developers.openai.com/api/docs/deprecations#2026-10-01-text-to-speech-models).
> For new integrations, use [the Realtime API](https://developers.openai.com/api/docs/guides/realtime) with `gpt-realtime-2.1-mini`.
> The Speech endpoint does not accept this replacement model. See the [text-to-speech guide](https://developers.openai.com/api/docs/guides/text-to-speech).

![screenshot](./public/screenshot.jpg)

## How to run

Use Node.js 22 and npm. You can explore voices, edit presets, and view code without credentials.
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

4. Start the local server and open [http://localhost:3000](http://localhost:3000).

   ```bash
   npm run dev -- --hostname 127.0.0.1
   ```

5. **(Optional) Enable short share links**

   Without database storage, Share builds a link in the browser without
   sending the script to the server. The script, vibe, and voice follow `#`
   in the URL. Anyone with the link can read them.

   For shorter links, set `POSTGRES_URL` in `.env.local` to
   [Neon's pooled connection string](https://neon.com/docs/connect/connection-pooling#how-to-use-connection-pooling)
   (look for `-pooler` in the hostname) and restart the server.
   The app uses `@vercel/postgres` to send SQL over HTTP, so other providers
   must support Neon's HTTP API as well as connection pooling.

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

## Local checks

Run `npm test`, `npm run lint`, and `npm run build` with the development server stopped. JetBrains Mono is served locally through Fontsource under the [SIL Open Font License](public/licenses/jetbrains-mono.txt). To check the production build locally, run `npm start -- --hostname 127.0.0.1`.

> [!NOTE]
> A publicly reachable server lets other people generate audio using your API key. Protect it with authentication, rate limits, and spending controls before deploying.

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
