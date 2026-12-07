"use client";

import type { AnalyticsEventName } from "@/lib/analytics/events";

type TrackOptions = {
  trainingId?: string;
  metadata?: Record<string, unknown>;
};

/**
 * Fire-and-forget product event. Analytics must never stand between the
 * reader and the lecture: failures are swallowed, and nothing is awaited.
 */
export function trackEvent(
  event: AnalyticsEventName,
  { trainingId, metadata }: TrackOptions = {},
): void {
  try {
    void fetch("/api/events", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        event,
        ...(trainingId ? { trainingId } : {}),
        ...(metadata ? { metadata } : {}),
      }),
      keepalive: true,
    }).catch(() => {});
  } catch {
    // Logging is best-effort and must never break the page.
  }
}
