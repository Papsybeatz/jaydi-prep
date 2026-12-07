import { handleAnalyticsEvent } from "@/lib/analytics/events";
import { insertAnalyticsEvent } from "@/lib/db/analytics";
import { getAuthenticatedUser } from "@/lib/supabase/server";

export const runtime = "nodejs";

/** Accepts one allowlisted product event from the signed-in client. */
export async function POST(request: Request): Promise<Response> {
  return handleAnalyticsEvent(request, {
    getUser: getAuthenticatedUser,
    insert: insertAnalyticsEvent,
  });
}
