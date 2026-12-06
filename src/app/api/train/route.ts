import { saveTraining } from "@/lib/db/trainings";
import { SupabaseConfigurationError } from "@/lib/supabase/config";
import { getAuthenticatedUser } from "@/lib/supabase/server";

// Creating a training is now just a database insert: the lecture is written
// section by section by /api/train/[id]/section, which each get their own
// function invocation and their own 60s budget.
export const maxDuration = 60;

type TrainResponse = { id: string; lectureText: string } | { error: string };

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
    console.error("Could not validate session for training creation.", error);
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
    console.error("Could not save training.", error);
    return jsonResponse({ error: "Failed to save your training." }, 500);
  }
}
