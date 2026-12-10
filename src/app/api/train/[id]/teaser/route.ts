import { insertAnalyticsEvent, recentEventTimestamps } from "@/lib/db/analytics";
import { getTraining } from "@/lib/db/trainings";
import { evaluateLimit, getLimit, windowStartIso } from "@/lib/limits";
import {
  createTrainingAudioUrl,
  trainingAudioObjectExists,
  trainingTeaserPath,
  uploadTrainingAudio,
} from "@/lib/storage/trainingAudio";
import { getAuthenticatedUser } from "@/lib/supabase/server";
import { isTtsConfigured, synthesizeSpeech } from "@/lib/tts/generateAudio";
import { handleTeaser } from "@/lib/tts/teaser";

export const runtime = "nodejs";
export const maxDuration = 60;

// Preview links are valid for a quarter of an hour — long enough to start
// playback, short enough that the private object never becomes shareable.
const TEASER_URL_TTL_SECONDS = 60 * 15;

/**
 * The free teaser: the first ~2,600 characters of the lecture, narrated by the
 * same provider and voice the paid product uses. The object is stored at a
 * fixed path, so repeat plays cost nothing and the teaser is generated once.
 */
export async function POST(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  const { id } = await params;

  return handleTeaser(id, {
    getUser: getAuthenticatedUser,
    getTraining: async (trainingId, userId) => {
      const training = await getTraining(trainingId, userId);
      return training ? { id: training.id, lectureText: training.lectureText } : null;
    },
    store: {
      exists: trainingAudioObjectExists,
      createUrl: (path) => createTrainingAudioUrl(path, TEASER_URL_TTL_SECONDS),
      upload: uploadTrainingAudio,
    },
    isConfigured: isTtsConfigured,
    synthesize: (text) => synthesizeSpeech(text),
    teaserPath: trainingTeaserPath,
    checkTeaserBudget: async (userId) => {
      const limit = getLimit("teaser");
      let timestamps: string[] = [];
      try {
        timestamps = await recentEventTimestamps(
          userId,
          "teaser_generated",
          windowStartIso(),
        );
      } catch (error) {
        console.error("Could not count recent teaser syntheses.", error);
      }
      return evaluateLimit({ kind: "teaser", timestamps, limit });
    },
    recordTeaserSynthesis: async (userId, trainingId) => {
      await insertAnalyticsEvent({
        user_id: userId,
        training_id: trainingId,
        event: "teaser_generated",
        metadata: {},
      });
    },
  });
}
