import { LECTURE_SECTIONS } from "@/lib/ai/lectureSections";
import { insertAnalyticsEvent, recentEventTimestamps } from "@/lib/db/analytics";
import { getTraining, resetTrainingForRegeneration } from "@/lib/db/trainings";
import {
  evaluateLimit,
  getLimit,
  limitExceededBody,
  windowStartIso,
} from "@/lib/limits";
import { SupabaseConfigurationError } from "@/lib/supabase/config";
import { getAuthenticatedUser } from "@/lib/supabase/server";

export const runtime = "nodejs";
// Resetting is a single database update; no generation happens inside this
// request. The client then drives the same sequential section loop as the home
// page, one section per invocation.
export const maxDuration = 30;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type RegenerateResponse =
  | { id: string; sectionIds: string[]; totalSections: number }
  | { error: string; limit?: number; retryAfter?: number };

function jsonResponse(body: RegenerateResponse, status = 200): Response {
  return Response.json(body, { status });
}

/**
 * Reset a pre-sectional lecture so the client can rebuild it with the current
 * section pipeline.
 *
 * Ownership is enforced by the user's session: the lookup and the update both
 * filter on user_id, so another user's row reads as 404. The update itself can
 * be repeated safely — clearing an already-cleared row changes nothing and
 * still returns the same section list.
 */
export async function POST(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  const { id } = await params;
  if (!UUID.test(id)) {
    return jsonResponse({ error: "Training not found." }, 404);
  }

  let user;
  try {
    user = await getAuthenticatedUser();
  } catch (error) {
    if (error instanceof SupabaseConfigurationError) {
      return jsonResponse({ error: error.message }, 503);
    }
    console.error("Could not validate session for regeneration.", error);
    return jsonResponse({ error: "Could not verify your session." }, 500);
  }
  if (!user) {
    return jsonResponse({ error: "Sign in to regenerate a training." }, 401);
  }

  let training;
  try {
    training = await getTraining(id, user.id);
  } catch (error) {
    console.error("Could not load the training for regeneration.", error);
    return jsonResponse({ error: "Could not load this training." }, 500);
  }
  if (!training) {
    return jsonResponse({ error: "Training not found." }, 404);
  }

  // Regeneration re-spends one LLM call per section, so it is capped too. There is no
  // extra table: a regeneration is counted from the `regenerate_started` event
  // recorded below, which is RLS-scoped and already indexed by user and time.
  const limit = getLimit("regenerate");
  let timestamps: string[] = [];
  try {
    timestamps = await recentEventTimestamps(
      user.id,
      "regenerate_started",
      windowStartIso(),
    );
  } catch (error) {
    console.error("Could not count recent regenerations for the daily limit.", error);
  }
  const decision = evaluateLimit({ kind: "regenerate", timestamps, limit });
  if (!decision.allowed) {
    return jsonResponse(limitExceededBody(decision), 429);
  }

  try {
    await resetTrainingForRegeneration(id, user.id);
  } catch (error) {
    console.error("Could not reset the training for regeneration.", error);
    return jsonResponse({ error: "Could not reset this training." }, 500);
  }

  // Record the spend only once the reset succeeded, so a failed request never
  // counts against the user's daily allowance.
  try {
    await insertAnalyticsEvent({
      user_id: user.id,
      training_id: id,
      event: "regenerate_started",
      metadata: {},
    });
  } catch (error) {
    console.error("Could not record the regenerate_started event.", error);
  }

  return jsonResponse({
    id,
    sectionIds: LECTURE_SECTIONS.map((section) => section.id),
    totalSections: LECTURE_SECTIONS.length,
  });
}
