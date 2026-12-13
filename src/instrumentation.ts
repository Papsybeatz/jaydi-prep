import * as Sentry from "@sentry/nextjs";

/**
 * Next.js server instrumentation.
 *
 * `register` initialises Sentry per runtime, but only when SENTRY_DSN is set —
 * without it nothing is initialised and unhandled-error capture is a no-op.
 *
 * `onRequestError` is what reports unhandled server errors from App Router
 * route handlers and server components (including /api/parse-resume, /api/train
 * and friends) with the request path attached. Handled errors are reported
 * explicitly through `src/lib/monitoring.ts`.
 */
export async function register(): Promise<void> {
  if (!process.env.SENTRY_DSN) {
    return;
  }

  if (process.env.NEXT_RUNTIME === "nodejs") {
    await import("./sentry.server.config");
  }
  if (process.env.NEXT_RUNTIME === "edge") {
    await import("./sentry.edge.config");
  }
}

export const onRequestError = Sentry.captureRequestError;
