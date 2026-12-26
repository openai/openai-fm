# Running a hosted demo

Local examples only need `OPENAI_API_KEY`. Hosted mode is for a shared, metered deployment behind Vercel. Configure the project firewall, bot protection and provider spend controls separately. Restrict deployments and origins so clients cannot supply their own [forwarded IP header](https://vercel.com/docs/headers/request-headers#x-vercel-forwarded-for). Validate that header at the actual ingress before serving traffic. Never set `VERCEL=1` on an untrusted self-hosted listener.

## Configure a protected deployment

1. Require reviewed source and passing checks. Keep production credentials out of forks, untrusted previews, pull request jobs, browser code and artifacts. Use a separate key and database for staging.
2. Install [usage.sql](usage.sql) as the database owner and create the [shares table](../../README.md#how-to-run). The application role needs schema usage and function execution. Grant select and insert on the counter columns `ip_hash`, `action`, `window_start`, `count` and the share columns `id`, `input`, `prompt`, `voice`. Only `count` and `updated_at` on the counters need update access. Verify [effective permissions](../../scripts/check-usage.sql) as the runtime role. Existing counter and share rows are preserved. Apply a retention policy for expired counters. Treat hashed IPs as sensitive.
3. Remove `OPENAI_API_KEY` from the hosted environment. Set the server variables below plus a pooled Neon `POSTGRES_URL`. Storage alone still works for short links in the sample.

| Setting | Purpose |
| --- | --- |
| `FM_HOSTED` | Set to `1` behind verified Vercel ingress. |
| `FM_HOSTED_KEY` | A dedicated restricted key with access to the Realtime model. |
| `FM_DAILY_LIMIT` | Maximum generations per IP per UTC day. |
| `FM_WEEKLY_LIMIT` | Maximum downloads per IP per week starting Monday at midnight UTC. |
| `FM_APPROVED_LIMITS` | Required for hosted Vercel production. Set this separately to the approved daily and weekly values joined with a slash, in that order. Keep it out of Git. |

Use positive integers up to nine digits. Incomplete or conflicting settings disable new generation. With a sample key, even blank hosted variables must be unset. Failed reservations return 503. A denied allowance returns 429 with `Retry-After`. Both counters are reserved together for an initial download. Once admitted, failed or cancelled attempts can still count. Reusing an audio blob requires a separate download reservation. The allowance meters UI exports. Playback itself delivers audio to the client.

Short-link writes require a valid hosted configuration and trusted ingress.
Rate-limit writes to `/api/share` at ingress. They do not consume a generation
or download allowance. If storage is unavailable, the browser falls back to
a link containing the script, vibe and voice. `FM_PUBLIC_ORIGIN` only applies
to the non-hosted sample.

## Bundle reviewed presets

Run `node scripts/verify-hosted.ts --list` for the filenames corresponding to current readings. Place previously approved Marin recordings under `hosted-presets/` in the build directory, outside the public assets. Supply them through a trusted build step. They are ignored by Git. The expected format is the app’s canonical 24 kHz, 16-bit mono PCM WAV, with up to 4 MB of samples. Validate the contents by listening before release. Run `node scripts/verify-hosted.ts --local` to check all files before building. A changed model or reading event changes the filenames.

A missing or invalid preset follows the metered generation path. Cached plays skip generation charges. All UI downloads still count. Custom audio stays in process memory for reuse by the same IP and exact reading for up to 15 minutes, subject to eviction (64 entries or 32 MiB). Concurrent misses can each consume quota. Shared networks share limits.

## Verify and roll back

- Run `bash scripts/test-usage.sh` with local PostgreSQL 16 tools. The script creates a disposable socket-only cluster. Run `npm run package` on Linux with Chromium installed to exercise both UI modes without credentials.
- Protect and rate-limit `/api/generate`, `/api/download`, `/api/share` and `/api/hosted-check` at ingress. Test denial and storage failure with isolated staging resources. Verify that [disconnects](https://vercel.com/docs/functions/functions-api-reference#cancel-requests) during admission and generation abort the underlying requests. Confirm generation, download and both share formats. Check logs for outcomes and elapsed time. Never log script text, IPs, raw errors or credentials.
- On a staged build with Vercel system variables enabled, run `node scripts/verify-hosted.ts https://your-host.example "$EXPECTED_GIT_SHA"` from a trusted runner with the same verified asset pack. Use the exact HTTPS origin without a trailing slash. The read-only probe checks the Git revision and a fixed preset digest. It cannot call the provider or exercise quotas. Verify the deployed role separately with an authorized download reservation and a disposable identity before promotion.
- Repeat after promotion. Monitor availability, reservation errors, denials, cache hits, provider failures, latency and spend. On unexpected behavior close paid generation at ingress first. Restore a known-good immutable deployment with working controls. Leave stored links and quota rows in place.

## Release from main

Only pushes to `openai/openai-fm` on `main` run the production job after CI passes. Pull requests, forks and manual dispatches only test. The job reads the pushed Git tree in a clean runner without installing packages. It stages a production build on Vercel with automatic domain assignment disabled. Keep the project disconnected from Git and automatic promotion off to prevent a second deployment path.

Before building, Vercel compares the effective limits to the approved pair and checks the quota function signature, invoker rights and database grants with a catalog query. No quota is spent. A mismatch stops the build. Production health and metered requests also reject mismatched limits. Update the approved pair only for a deliberate policy change. Keep preview limits independent.

- Restrict the GitHub `production` environment to the `main` branch. Set environment variables `VERCEL_ORG_ID` and `VERCEL_PROJECT_ID` and environment secrets `VERCEL_TOKEN` (scoped to this project) and `VERCEL_AUTOMATION_BYPASS_SECRET` (dedicated to these probes). Keep all app credentials in Vercel. Rotate deployment credentials before expiration.
- The manifest in `scripts/production-presets.json` references reviewed files already uploaded to the Vercel team. Keep an independent backup. For changed readings, upload the reviewed WAVs before merging and update the manifest, including byte counts, Vercel SHA-1 identifiers, SHA-256 checksums and the default ID. Run `node --input-type=module -e 'import {checkPack} from "./scripts/production-pack.ts"; await checkPack()'` with the pack present. The remote build checks the same files, hosted settings and Git revision. Missing files stop the release.
- The staged and live probes verify the application HTML, security policy, JavaScript, revision, default recording, a database lookup for an unused share ID and API guards. They use an automation header and do not test public bot challenges, paid speech, quota writes or player interaction. Keep public browser monitoring and isolated quota tests enabled.
- Check the Actions job summary for the candidate and previous deployment IDs. A stale commit or failed preflight stops promotion. After promotion both production domains must resolve to the candidate and the apex must redirect to the canonical site. A failed live check fails the job. Inspect routing before using Vercel Instant Rollback to the recorded previous deployment. Pause releases during incident response. Retry the failed push run only if its commit is still the tip of main.
