import {
  LectureConfigurationError,
  LectureGenerationError,
  generateSectionText,
} from "@/lib/ai/generateLecture";
import {
  LECTURE_SECTIONS,
  assembleLecture,
  getLectureSection,
} from "@/lib/ai/lectureSections";
import { getTraining, setTrainingSections } from "@/lib/db/trainings";
import { SupabaseConfigurationError } from "@/lib/supabase/config";
import { getAuthenticatedUser } from "@/lib/supabase/server";
import { reportError } from "@/lib/monitoring";

export const runtime = "nodejs";
// One section fits comfortably in 60s; the LLM abort fires at 45s so a slow
// provider still returns our JSON error instead of Vercel's plain-text 500.
export const maxDuration = 60;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type SectionResponse =
  | {
      id: string;
      sectionId: string;
      sectionIndex: number;
      totalSections: number;
      lectureText: string;
      complete: boolean;
    }
  | { error: string };

function jsonResponse(body: SectionResponse, status = 200): Response {
  return Response.json(body, { status });
}

/**
 * Generate exactly one lecture section and merge it into the row.
 *
 * Sections are stored by id in `sections` and assembled in LECTURE_SECTIONS
 * order, so a retried or out-of-order section can never scramble the lecture.
 * `lectureText` is kept as the assembled markdown for existing pages.
 */
export async function POST(
  request: Request,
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
    await reportError("Could not validate session for section generation.", error, {
      area: "api/train/section",
    });
    return jsonResponse({ error: "Could not verify your session." }, 500);
  }
  if (!user) {
    return jsonResponse({ error: "Sign in to generate a training." }, 401);
  }

  let body: { sectionId?: unknown; index?: unknown };
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ error: "Request body must be valid JSON." }, 400);
  }

  let section = typeof body.sectionId === "string"
    ? getLectureSection(body.sectionId)
    : undefined;
  if (!section && typeof body.index === "number" && Number.isInteger(body.index)) {
    section = LECTURE_SECTIONS[body.index];
  }
  if (!section) {
    return jsonResponse({ error: "Unknown lecture section." }, 400);
  }

  let training;
  try {
    training = await getTraining(id, user.id);
  } catch (error) {
    await reportError("Could not load the training for section generation.", error, {
      area: "api/train/section",
    });
    return jsonResponse({ error: "Could not load this training." }, 500);
  }
  if (!training) {
    return jsonResponse({ error: "Training not found." }, 404);
  }

  let text: string;
  try {
    // A cut-off section is retried once with a larger budget inside this helper
    // and never saved truncated.
    text = await generateSectionText({
      sectionInstruction: section.instruction,
      sectionTitle: section.title,
      resume: training.resume,
      jobDescription: training.jobDescription,
    });
  } catch (error) {
    if (error instanceof LectureConfigurationError) {
      return jsonResponse({ error: error.message }, 503);
    }
    if (error instanceof LectureGenerationError) {
      await reportError(`Lecture section "${section.id}" failed.`, error, {
        area: "api/train/section",
        extra: { sectionId: section.id, trainingId: id },
      });
      return jsonResponse({ error: error.message }, 502);
    }
    await reportError(`Unexpected failure generating section "${section.id}".`, error, {
      area: "api/train/section",
      extra: { sectionId: section.id, trainingId: id },
    });
    return jsonResponse({ error: "Failed to generate this section." }, 500);
  }

  const sections = { ...(training.sections ?? {}), [section.id]: text };
  const lectureText = assembleLecture(sections);
  const complete = LECTURE_SECTIONS.every((candidate) =>
    Boolean(sections[candidate.id]?.trim()),
  );

  try {
    await setTrainingSections(id, user.id, sections, lectureText);
  } catch (error) {
    await reportError("Could not save the generated lecture section.", error, {
      area: "api/train/section",
    });
    return jsonResponse({ error: "Failed to save this section." }, 500);
  }

  return jsonResponse({
    id,
    sectionId: section.id,
    sectionIndex: LECTURE_SECTIONS.indexOf(section),
    totalSections: LECTURE_SECTIONS.length,
    lectureText,
    complete,
  });
}
