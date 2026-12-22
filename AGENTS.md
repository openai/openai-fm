# Repository Guidelines

## Project Structure & Module Organization
- `src/app`: Next.js App Router entry; `page.tsx`, `layout.tsx`, global styles, and API routes under `api/` for generate/share features.
- `src/components`: Feature and UI components (`TTSPage`, controls, dialogs) plus primitives in `components/ui`.
- `src/hooks`: Custom hooks for audio, clipboard, scrolling, and service worker behavior.
- `src/lib`: Shared state (`store.ts` with Zustand), prompt/voice data, utilities, and types.
- `public`: Static assets including `screenshot.jpg`. Add new static files here.

## Build, Test, and Development Commands
- Use Node.js 26 to match CI. Run `nvm use` if using nvm, then `npm ci` to install the locked dependencies.
- `npm run dev` starts the Turbopack dev server at `http://localhost:3000`.
- `npm run build` produces a production build.
- `npm run start` serves the production build.
- `npm run lint` runs Biome on TypeScript, including React and Next.js rules. Warnings fail the check.
- `npm run typecheck` runs TypeScript 7 without emitting files.
- `npm test` runs the Node.js tests in `tests/*.test.ts`.

## Coding Style & Naming Conventions
- Use TypeScript and ESM for all source and tests. Node.js imports need explicit `.ts` extensions and type-only imports need `import type`.
- Add `"use client"` to React components that touch browser APIs.
- Use 2-space indentation; keep imports ordered: core libs, third-party, internal modules.
- Naming: `PascalCase` for components, `useX` for hooks, `camelCase` for variables/functions, and descriptive file names (e.g., `DownloadButton.tsx`).
- Styling via Tailwind utility classes; prefer existing UI primitives over ad-hoc inline styles.

## Testing Guidelines
- Add regression tests under `tests/` with the `.test.ts` suffix so `npm test` picks them up.
- Manually check affected flows such as playback, download, sharing (with Postgres configured), and playback before the service worker takes control.

## Commit & Pull Request Guidelines
- Use short, imperative commit messages (e.g., `add voice picker guard`). Keep commits focused.
- Before opening a PR, run `npm run lint`, `npm test`, and `npm run build`.
- PR description should include: summary, linked issue (if any), notes on env/config changes, and screenshots or recordings for UI changes. Mention manual verification steps taken.

## Security & Configuration Tips
- Required env: `OPENAI_API_KEY` for text-to-speech. Sharing features need Postgres connection strings (`POSTGRES_URL`, etc.) as in `.env.example`. Do not commit secrets.
- Avoid logging API keys or responses that include sensitive data. Validate inputs on API routes to prevent misuse.
