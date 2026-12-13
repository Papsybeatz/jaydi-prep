import * as Sentry from "@sentry/nextjs";

// Server (Node.js runtime) Sentry setup. Called from `src/instrumentation.ts`
// only when SENTRY_DSN is set, so a deployment without a DSN never initialises
// the SDK and never emits SDK console output.
const dsn = process.env.SENTRY_DSN;

if (dsn) {
  Sentry.init({
    dsn,
    // Errors only by default; tracing is sampled lightly and can be set to 0.
    tracesSampleRate: 0.1,
    // No PII, no request bodies, no cookies, no query strings. This is the
    // SDK v11 equivalent of `sendDefaultPii: false`.
    dataCollection: {
      userInfo: false,
      cookies: false,
      httpBodies: [],
      urlQueryParams: false,
    },
    environment: process.env.VERCEL_ENV ?? process.env.NODE_ENV,
    release: process.env.VERCEL_GIT_COMMIT_SHA,
  });
}
