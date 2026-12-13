import * as Sentry from "@sentry/nextjs";

/**
 * Browser instrumentation. Inert unless NEXT_PUBLIC_SENTRY_DSN is set (the
 * public DSN, not the server one) so local/dev builds stay silent.
 * No session replay and no PII.
 */
const dsn = process.env.NEXT_PUBLIC_SENTRY_DSN;

if (dsn) {
  Sentry.init({
    dsn,
    tracesSampleRate: 0.1,
    dataCollection: {
      userInfo: false,
      cookies: false,
      httpBodies: [],
      urlQueryParams: false,
    },
    environment: process.env.NEXT_PUBLIC_VERCEL_ENV ?? process.env.NODE_ENV,
  });
}
