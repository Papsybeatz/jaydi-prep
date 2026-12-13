/**
 * Server-side error reporting.
 *
 * Sentry is deliberately inert unless `SENTRY_DSN` is set: without it this is
 * only a structured `console.error`. `@sentry/nextjs` is imported dynamically
 * so modules that are unit-tested outside Next (teaser, analytics) do not gain
 * a hard runtime dependency on the SDK, and so a missing SDK can never turn a
 * handled error into a crash.
 *
 * The DSN is read from the server environment only. Client-side capturing is
 * wired separately in `src/instrumentation-client.ts` with
 * `NEXT_PUBLIC_SENTRY_DSN`.
 *
 * Expected validation failures (400/401/404/429 and friends) must NOT be
 * reported — call this only where something actually broke.
 */

type ReportContext = {
  /** Short area label used as a console prefix and a Sentry tag. */
  area: string;
  /** Non-sensitive structured details (ids, counts, byte sizes — never bodies). */
  extra?: Record<string, unknown>;
  /** Defaults to "error". Use "warning" for recovered, non-fatal failures. */
  level?: "error" | "warning";
};

function describe(error: unknown): string {
  if (error instanceof Error) {
    return `${error.name || "Error"}: ${error.message || ""}`;
  }
  return String(error);
}

export function isSentryConfigured(): boolean {
  return Boolean(process.env.SENTRY_DSN);
}

export async function reportError(
  message: string,
  error: unknown,
  context: ReportContext,
): Promise<void> {
  // Always keep the Vercel-log line, with the error name, message and stack.
  console.error(
    `[${context.area}] ${message} (${describe(error)})`,
    error instanceof Error ? error.stack : error,
    context.extra ?? "",
  );

  if (!isSentryConfigured()) {
    return;
  }

  try {
    const Sentry = await import("@sentry/nextjs");
    Sentry.captureException(error, {
      level: context.level ?? "error",
      tags: { area: context.area },
      extra: context.extra,
    });
  } catch (reportingFailure) {
    // Telemetry must never break the request it is reporting on.
    console.error("[monitoring] Could not send an event to Sentry.", reportingFailure);
  }
}
