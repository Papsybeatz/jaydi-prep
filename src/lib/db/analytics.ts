import "server-only";

import type { AnalyticsEventName, AnalyticsRow } from "@/lib/analytics/events";
import { createSupabaseServerClient } from "@/lib/supabase/server";

/**
 * Insert an event with the user's own session. Row-level security only accepts
 * rows whose user_id matches auth.uid(), so no service-role key is needed.
 */
export async function insertAnalyticsEvent(row: AnalyticsRow): Promise<void> {
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.from("analytics_events").insert(row);
  if (error) {
    throw error;
  }
}

/**
 * Timestamps of one event type for this user inside the rolling limit window.
 * Regenerations and teaser syntheses are counted from events rather than a new
 * counter column: the events table is already RLS-scoped, indexed on
 * (user_id, created_at), and records the same fact the cap needs.
 */
export async function recentEventTimestamps(
  userId: string,
  event: AnalyticsEventName,
  sinceIso: string,
): Promise<string[]> {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase
    .from("analytics_events")
    .select("created_at")
    .eq("user_id", userId)
    .eq("event", event)
    .gte("created_at", sinceIso);

  if (error) {
    throw error;
  }

  return (data ?? [])
    .map((row) => row.created_at)
    .filter((value): value is string => typeof value === "string" && value.length > 0);
}
