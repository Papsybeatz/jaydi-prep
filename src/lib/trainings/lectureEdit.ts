/**
 * PATCH /api/train/[id]/lecture
 *
 * Lets the owner rewrite their lecture by hand. This handler is deliberately
 * pure with respect to generation: it validates, saves the text and stamps
 * `lectureEditedAt`. It imports no model, TTS or storage code, so saving a
 * lecture can never cost an API call — narration stays a separate, explicit,
 * one-credit action.
 *
 * Saving clears `sections` because the stored section map describes the old,
 * machine-written text; keeping it would let a later section write re-append
 * stale bodies on top of the edit. `lectureEditedAt` is what marks the row
 * complete from then on (see isLegacyTruncatedLecture).
 *
 * Deps are injected so the handler can be tested with no Supabase and a mocked
 * fetch that must record zero calls.
 */

export const MAX_LECTURE_CHARS = 40_000;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type LectureEditDeps = {
  getUser(): Promise<{ id: string } | null>;
  /** Owner-scoped lookup; another user's row must read as null. */
  loadTraining(id: string, userId: string): Promise<{ id: string } | null>;
  /** Persists the text, clears sections and returns the new lectureEditedAt. */
  saveLecture(id: string, userId: string, lectureText: string): Promise<string>;
};

type LectureEditResponse =
  | { ok: true; lectureEditedAt: string }
  | { error: string };

function json(body: LectureEditResponse, status = 200): Response {
  return Response.json(body, { status });
}

export async function patchLecture(
  id: string,
  request: Request,
  deps: LectureEditDeps,
): Promise<Response> {
  if (!UUID.test(id)) {
    return json({ error: "Training not found." }, 404);
  }

  let user: { id: string } | null;
  try {
    user = await deps.getUser();
  } catch (error) {
    console.error("Could not validate the session for a lecture edit.", error);
    return json({ error: "Could not verify your session." }, 500);
  }
  if (!user) {
    return json({ error: "Sign in to edit a lecture." }, 401);
  }

  let body: { lectureText?: unknown };
  try {
    body = (await request.json()) as { lectureText?: unknown };
  } catch {
    return json({ error: "Request body must be valid JSON." }, 400);
  }

  if (typeof body.lectureText !== "string") {
    return json({ error: "Send the lecture text as lectureText." }, 400);
  }

  const lectureText = body.lectureText.trim();
  if (lectureText.length === 0) {
    return json({ error: "The lecture text cannot be empty." }, 400);
  }
  if (lectureText.length > MAX_LECTURE_CHARS) {
    return json(
      {
        error: `The lecture text is too long — keep it under ${MAX_LECTURE_CHARS.toLocaleString("en-US")} characters.`,
      },
      400,
    );
  }

  let training: { id: string } | null;
  try {
    training = await deps.loadTraining(id, user.id);
  } catch (error) {
    console.error("Could not load the training for a lecture edit.", error);
    return json({ error: "Could not load this training." }, 500);
  }
  if (!training) {
    return json({ error: "Training not found." }, 404);
  }

  let lectureEditedAt: string;
  try {
    lectureEditedAt = await deps.saveLecture(id, user.id, lectureText);
  } catch (error) {
    console.error("Could not save the edited lecture.", error);
    return json({ error: "Could not save your edit." }, 500);
  }

  return json({ ok: true, lectureEditedAt });
}
