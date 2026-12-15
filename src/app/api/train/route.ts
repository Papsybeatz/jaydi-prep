import { recentTrainingTimestamps, saveTraining } from "@/lib/db/trainings";
import {
  evaluateLimit,
  getLimit,
  limitExceededBody,
  windowStartIso,
} from "@/lib/limits";
import { SupabaseConfigurationError } from "@/lib/supabase/config";
import { getAuthenticatedUser } from "@/lib/supabase/server";
import { reportError } from "@/lib/monitoring";

// Creating a training is now just a database insert: the lecture is written
// section by section by /api/train/[id]/section, which each get their own
// function invocation and their own 60s budget.
export const maxDuration = 60;

type TrainResponse =
  | { id: string; lectureText: string }
  | { error: string; limit?: number; retryAfter?: number };

function jsonResponse(body: TrainResponse, status = 200): Response {
  return Response.json(body, { status });
}

export async function POST(request: Request): Promise<Response> {
  let user;
  try {
    user = await getAuthenticatedUser();
  } catch (error) {
    if (error instanceof SupabaseConfigurationError) {
      return jsonResponse({ error: error.message }, 503);
    }
    await reportError("Could not validate session for training creation.", error, {
      area: "api/train",
    });
    return jsonResponse({ error: "Could not verify your session." }, 500);
  }
  if (!user) {
    return jsonResponse({ error: "Sign in to create and save a training." }, 401);
  }

  let body: { resume?: unknown; jobDescription?: unknown };
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ error: "Request body must be valid JSON." }, 400);
  }

  const { resume, jobDescription } = body;
  if (typeof resume !== "string" || !resume.trim()) {
    return jsonResponse({ error: "Resume is required." }, 400);
  }
  if (typeof jobDescription !== "string" || !jobDescription.trim()) {
    return jsonResponse({ error: "Job description is required." }, 400);
  }
  const maxChars = 20_000;
  if (resume.length > maxChars || jobDescription.length > maxChars) {
    return jsonResponse(
      { error: `Resume or job description must be less than ${maxChars} characters.` },
      400,
    );
  }

  // Abuse protection: every training costs real money (one call per section), so a
  // single account can only create DAILY_TRAINING_LIMIT of them per rolling 24
  // hours. The count is scoped by RLS to this user's own rows. If the count
  // query itself fails we let the request through and log it — a database
  // blip should not read as "you are over the limit" to a legitimate user.
  const limit = getLimit("training");
  let timestamps: string[] = [];
  try {
    timestamps = await recentTrainingTimestamps(user.id, windowStartIso());
  } catch (error) {
    await reportError("Could not count recent trainings for the daily limit.", error, {
      area: "api/train",
      level: "warning",
    });
  }
  const decision = evaluateLimit({ kind: "training", timestamps, limit });
  if (!decision.allowed) {
    return jsonResponse(limitExceededBody(decision), 429);
  }

  // Sections are generated one at a time by the client calling
  // /api/train/[id]/section, so this route never waits on the LLM provider.
  // lectureText starts empty and is assembled as sections arrive.
  // Creating a training never spends a credit. Narration is a separate,
  // deliberate action on /training/[id], so "N narrations" means N of your
  // choice rather than "the next N you happen to create".
  try {
    const training = await saveTraining(
      {
        resume: resume.trim(),
        jobDescription: jobDescription.trim(),
        lectureText: "",
        sections: {},
        audioPath: "",
      },
      user.id,
    );

    return jsonResponse({ id: training.id, lectureText: training.lectureText });
  } catch (error) {
    if (error instanceof SupabaseConfigurationError) {
      return jsonResponse({ error: error.message }, 503);
    }
    await reportError("Could not save training.", error, { area: "api/train" });
    return jsonResponse({ error: "Failed to save your training." }, 500);
  }
}
