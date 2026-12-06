import { LECTURE_SECTIONS } from "@/lib/ai/lectureSections";
import { getTraining, resetTrainingForRegeneration } from "@/lib/db/trainings";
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
  | { error: string };

function jsonResponse(body: RegenerateResponse, status = 200): Response {
  return Response.json(body, { status });
}

/**
 * Reset a pre-sectional lecture so the client can rebuild it with the current
 * 7-section pipeline.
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

  try {
    await resetTrainingForRegeneration(id, user.id);
  } catch (error) {
    console.error("Could not reset the training for regeneration.", error);
    return jsonResponse({ error: "Could not reset this training." }, 500);
  }

  return jsonResponse({
    id,
    sectionIds: LECTURE_SECTIONS.map((section) => section.id),
    totalSections: LECTURE_SECTIONS.length,
  });
}
