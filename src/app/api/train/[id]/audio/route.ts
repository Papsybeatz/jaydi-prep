import { getTraining } from "@/lib/db/trainings";
import {
  buildTrainingAudioFilename,
  encodeFilenameForHeader,
} from "@/lib/downloads/audioFilename";
import { reportError } from "@/lib/monitoring";
import { downloadTrainingAudio } from "@/lib/storage/trainingAudio";
import { SupabaseConfigurationError } from "@/lib/supabase/config";
import { getAuthenticatedUser } from "@/lib/supabase/server";

export const runtime = "nodejs";
// A download is one storage read; the budget leaves room for a slow object on
// a cold start without holding the function open.
export const maxDuration = 60;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type AudioErrorResponse = { error: string };

function jsonResponse(body: AudioErrorResponse, status: number): Response {
  return Response.json(body, { status });
}

/**
 * Same-origin download for a narrated training.
 *
 * Playback keeps using the short-lived signed URL so it starts instantly; only
 * the download goes through this route, because a browser ignores the
 * `download` attribute on a cross-origin link and would otherwise save the
 * storage UUID as the filename.
 *
 * Ownership is whatever `getTraining(id, userId)` returns: RLS plus the
 * explicit user_id filter means another user's row is simply not found.
 */
export async function GET(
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
    await reportError("Could not validate the session for an audio download.", error, {
      area: "training-audio-download",
    });
    return jsonResponse({ error: "Could not verify your session." }, 500);
  }
  if (!user) {
    return jsonResponse({ error: "Sign in to download this audio." }, 401);
  }

  let training;
  try {
    training = await getTraining(id, user.id);
  } catch (error) {
    await reportError("Could not load a training for an audio download.", error, {
      area: "training-audio-download",
      extra: { trainingId: id },
    });
    return jsonResponse({ error: "Could not load this training." }, 500);
  }
  if (!training) {
    return jsonResponse({ error: "Training not found." }, 404);
  }
  if (!training.audioPath) {
    return jsonResponse({ error: "This training has no audio yet." }, 404);
  }

  let bytes: Buffer;
  try {
    bytes = await downloadTrainingAudio(training.audioPath);
  } catch (error) {
    await reportError("Could not download stored training audio.", error, {
      area: "training-audio-download",
      extra: { trainingId: id, path: training.audioPath },
    });
    return jsonResponse(
      { error: "Could not fetch the audio for this training. Please try again." },
      502,
    );
  }

  const filename = buildTrainingAudioFilename(
    training.jobDescription,
    training.createdAt,
  );
  const body = new Uint8Array(bytes);

  return new Response(body, {
    status: 200,
    headers: {
      "Content-Type": "audio/mpeg",
      "Content-Length": String(body.byteLength),
      "Content-Disposition": `attachment; filename="${filename}"; filename*=UTF-8''${encodeFilenameForHeader(filename)}`,
      "Cache-Control": "private, max-age=3600",
    },
  });
}
