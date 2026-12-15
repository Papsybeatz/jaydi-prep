import "server-only";

import { consumeAudioCredit } from "@/lib/db/purchases";
import {
  getTraining,
  setTrainingAudioGeneratedAt,
  setTrainingAudioPath,
} from "@/lib/db/trainings";
import {
  createTrainingAudioUrl,
  downloadTrainingAudio,
  listTrainingAudioPartIndexes,
  removeTrainingAudioObjects,
  trainingAudioPartPath,
  trainingAudioPath,
  uploadTrainingAudio,
} from "@/lib/storage/trainingAudio";
import { getAuthenticatedUser } from "@/lib/supabase/server";
import { isTtsConfigured, synthesizeSpeech } from "@/lib/tts/generateAudio";
import type { NarrationDeps } from "@/lib/tts/narrationParts";

/**
 * The real wiring for the narration part endpoints. Kept in one place so the
 * plan / part / finalize routes cannot drift apart on auth, storage paths or
 * credit handling.
 */
export function createNarrationDeps(): NarrationDeps {
  return {
    getUser: getAuthenticatedUser,
    getTraining: async (trainingId, userId) => {
      const training = await getTraining(trainingId, userId);
      return training
        ? {
            id: training.id,
            lectureText: training.lectureText,
            audioPath: training.audioPath,
            audioGeneratedAt: training.audioGeneratedAt,
            lectureEditedAt: training.lectureEditedAt,
          }
        : null;
    },
    isConfigured: isTtsConfigured,
    synthesize: (text, options) =>
      synthesizeSpeech(text, { budgetMs: options?.budgetMs }),
    listParts: listTrainingAudioPartIndexes,
    partPath: trainingAudioPartPath,
    finalPath: trainingAudioPath,
    upload: uploadTrainingAudio,
    download: downloadTrainingAudio,
    createUrl: (path) => createTrainingAudioUrl(path),
    remove: removeTrainingAudioObjects,
    setAudioPath: setTrainingAudioPath,
    setAudioGeneratedAt: setTrainingAudioGeneratedAt,
    consumeCredit: consumeAudioCredit,
  };
}
