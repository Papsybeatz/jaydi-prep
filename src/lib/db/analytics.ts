import "server-only";

import type { AnalyticsRow } from "@/lib/analytics/events";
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
