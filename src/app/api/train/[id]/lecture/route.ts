import { patchLecture } from "@/lib/trainings/lectureEdit";
import { getTraining, setTrainingLectureText } from "@/lib/db/trainings";
import { getAuthenticatedUser } from "@/lib/supabase/server";

export const runtime = "nodejs";
// A single database update: no model or speech call happens here by design.
export const maxDuration = 30;

/** Edit a lecture's text. Free — narration is never regenerated implicitly. */
export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  const { id } = await params;
  return patchLecture(id, request, {
    getUser: getAuthenticatedUser,
    loadTraining: async (trainingId, userId) => {
      const training = await getTraining(trainingId, userId);
      return training ? { id: training.id } : null;
    },
    saveLecture: setTrainingLectureText,
  });
}
