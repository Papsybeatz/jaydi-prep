# Error monitoring (Sentry)

Sentry is wired so that it is **completely inert unless a DSN is configured**.
Without a DSN there is no SDK initialisation, no network request and no console
output — a local or preview deployment with no Sentry project behaves exactly as
before.

## What to set in Vercel

| Variable | Runtime | Required? | Purpose |
| --- | --- | --- | --- |
| `SENTRY_DSN` | server (Node + edge) | for server monitoring | Server-side DSN |
| `NEXT_PUBLIC_SENTRY_DSN` | browser | for client monitoring | Same DSN, exposed to the browser |
| `SENTRY_ORG` | build | optional | Org slug, only for source-map upload |
| `SENTRY_PROJECT` | build | optional | Project slug, only for source-map upload |
| `SENTRY_AUTH_TOKEN` | build | optional | Auth token, only for source-map upload |

Notes:

- Add the variables to the Vercel project (Production and Preview as needed) and
  redeploy. `NEXT_PUBLIC_*` values are inlined at build time, so changing
  `NEXT_PUBLIC_SENTRY_DSN` requires a new build.
- `SENTRY_ORG` / `SENTRY_PROJECT` / `SENTRY_AUTH_TOKEN` are **not consumed by the
  current wiring**. They are only read by `withSentryConfig`, which we
  deliberately did not add (see below), so stack traces are not source-mapped
  yet. Add them if you later opt into source-map upload.
- The app runs fine without any of these. Setting `SENTRY_DSN` alone enables
  server monitoring; setting `NEXT_PUBLIC_SENTRY_DSN` too enables browser errors.

## Wiring

- `src/instrumentation.ts` — `register()` initialises the Node or edge Sentry
  config only when `SENTRY_DSN` is set. It also exports
  `onRequestError = Sentry.captureRequestError`, which is what reports unhandled
  errors in App Router route handlers and server components (with the request
  path/method attached).
- `src/sentry.server.config.ts` / `src/sentry.edge.config.ts` — `Sentry.init`
  with `tracesSampleRate: 0.1`, no PII (`dataCollection.userInfo: false`, no
  cookies, no HTTP bodies, no query strings), no session replay.
- `src/instrumentation-client.ts` — browser `Sentry.init` from
  `NEXT_PUBLIC_SENTRY_DSN`, same sampling and privacy settings.
- `src/lib/monitoring.ts` — `reportError(message, error, { area, extra })`. It
  always writes a structured `console.error` line (area, error name/message,
  stack, context) so Vercel logs stay useful, and additionally sends the
  exception to Sentry when `SENTRY_DSN` is set. The SDK is imported dynamically
  so nothing breaks if it is unavailable.

### Why not `withSentryConfig`?

`withSentryConfig` adds a build-time wrapper that rewrites parts of
`next.config.ts` (Turbopack/webpack hooks, tunnel route, source-map upload).
`next.config.ts` carries behaviour this app depends on — `serverExternalPackages`,
`outputFileTracingIncludes` for the PDF reader, the `x-vercel-skip-toolbar`
header and the permanent apex→www redirect — and source-map upload cannot be
verified without a real `SENTRY_AUTH_TOKEN`. Manual wiring captures the same
runtime errors without touching the config, so that is what we used. The cost is
that stack traces are not symbolicated; add `withSentryConfig` later (and the
three build variables above) if you want source maps.

### What is reported

Unhandled route-handler errors are automatic. Handled failures that used to be
`console.error`-only now also go to Sentry, tagged `area`:

| Area tag | Where |
| --- | --- |
| `api/parse-resume`, `resume.pdf`, `resume.docx` | resume extraction failures (route 500s, PDF/DOCX reader errors) |
| `api/train`, `api/train/section` | training creation, lecture-section generation/save |
| `api/train/narration`, `tts.teaser` | TTS/narration and teaser synthesis, storage, budget checks |
| `api/events` | analytics event writes |
| `api/stripe/webhook` | failure to record a completed checkout session |

Recovered, non-fatal problems (e.g. a failed limit-count query) are sent at
`warning` level. **Expected validation errors are never reported** — 400, 401,
402, 404, 413, 415, 422 and 429 responses are normal user input/config outcomes,
not incidents. Missing-configuration 503s are also not reported.

## How to tell it is working

1. Set `SENTRY_DSN` in Vercel and redeploy.
2. Add a temporary test route (or a temporary throw in an existing handler) that
   raises an error, e.g.:

   ```ts
   // src/app/api/sentry-check/route.ts (temporary — delete after testing)
   export async function GET() {
     throw new Error("Sentry verification error");
   }
   ```

3. Visit `/api/sentry-check` in production. Expect a 500 response and, within a
   minute, an issue titled "Error: Sentry verification error" in Sentry →
   Issues, tagged with the route.
4. Delete the temporary route.

Alternatively, trigger a handled failure: upload a corrupt PDF to
`/api/parse-resume` with a signed-in session — the "corrupt PDF" 422 is expected
and is *not* reported, but a reader failure (500/`extractorFailed`) is. The
deliberate test route is the reliable check.
