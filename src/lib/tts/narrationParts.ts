import {
  joinMp3Segments,
  TtsConfigurationError,
  type GeneratedAudio,
} from "./generateAudio";
import { chunkTextForSpeech } from "./chunkText";
import { reportError } from "../monitoring";
import { isNarrationStale } from "../trainings/audioStaleness";

/**
 * A full lecture is ~19,000 characters, which is five speech requests at the
 * provider's 4,000-character limit. Five requests cannot fit inside one 60s
 * serverless invocation, so narration is split across requests: plan, one
 * request per missing part, then finalise. Each part is stored as its own
 * object, which makes the loop resumable and a double-click harmless — the
 * objects are the state, so no database column is needed.
 *
 * No credit is spent until finalise, so a failed or abandoned loop costs the
 * user nothing.
 */

/** Per-request budget, comfortably under the route's 60s maxDuration. */
export const NARRATION_PART_BUDGET_MS = 45_000;

const PART_UPLOAD_MESSAGE =
  "That part was generated but could not be saved. Try again — completed parts are kept.";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const json = (body: unknown, status = 200): Response =>
  Response.json(body, { status });

export type NarrationTraining = {
  id: string;
  lectureText: string;
  audioPath: string;
  /** Null/undefined when the current audio predates staleness tracking. */
  audioGeneratedAt?: string | null;
  lectureEditedAt?: string | null;
};

export type NarrationDeps = {
  getUser(): Promise<{ id: string } | null>;
  getTraining(id: string, userId: string): Promise<NarrationTraining | null>;
  isConfigured(): boolean;
  synthesize(
    text: string,
    options?: { budgetMs?: number; chunkIndex?: number },
  ): Promise<GeneratedAudio>;
  /** Indexes of parts that already exist in storage, ascending. */
  listParts(userId: string, trainingId: string): Promise<number[]>;
  partPath(userId: string, trainingId: string, index: number): string;
  finalPath(userId: string, trainingId: string): string;
  upload(path: string, data: Buffer, contentType: string): Promise<void>;
  download(path: string): Promise<Buffer>;
  createUrl(path: string): Promise<string | null>;
  remove(paths: string[]): Promise<void>;
  setAudioPath(trainingId: string, userId: string, audioPath: string): Promise<void>;
  /** Stamped after a successful finalise so the audio is known to be current. */
  setAudioGeneratedAt(trainingId: string, userId: string, at: string): Promise<void>;
  consumeCredit(): Promise<string | null>;
};

type Loaded =
  | {
      ok: true;
      user: { id: string };
      training: NarrationTraining;
      chunks: string[];
    }
  | { ok: false; response: Response };

async function loadNarration(id: string, deps: NarrationDeps): Promise<Loaded> {
  if (!UUID.test(id)) {
    return { ok: false, response: json({ error: "Training not found." }, 404) };
  }

  let user: { id: string } | null;
  try {
    user = await deps.getUser();
  } catch (error) {
    await reportError("Could not validate session for narration.", error, {
      area: "api/train/narration",
    });
    return {
      ok: false,
      response: json({ error: "Could not verify your session." }, 500),
    };
  }
  if (!user) {
    return {
      ok: false,
      response: json({ error: "Sign in to narrate a training." }, 401),
    };
  }

  let training: NarrationTraining | null;
  try {
    training = await deps.getTraining(id, user.id);
  } catch (error) {
    await reportError("Could not load the training for narration.", error, {
      area: "api/train/narration",
    });
    return {
      ok: false,
      response: json({ error: "Could not load this training." }, 500),
    };
  }
  if (!training) {
    return { ok: false, response: json({ error: "Training not found." }, 404) };
  }

  const chunks = chunkTextForSpeech(training.lectureText);
  if (chunks.length === 0) {
    return {
      ok: false,
      response: json({ error: "This lecture has no text to narrate." }, 400),
    };
  }

  return { ok: true, user, training, chunks };
}

function missingIndexes(totalParts: number, ready: Set<number>): number[] {
  const missing: number[] = [];
  for (let index = 0; index < totalParts; index += 1) {
    if (!ready.has(index)) {
      missing.push(index);
    }
  }
  return missing;
}

/**
 * POST /api/train/[id]/narration/plan
 *
 * Reports how many parts exist and which one to narrate next. Never charges:
 * a plan call is free, so the client can call it again to resume.
 */
export async function planNarration(
  id: string,
  deps: NarrationDeps,
): Promise<Response> {
  const loaded = await loadNarration(id, deps);
  if (!loaded.ok) {
    return loaded.response;
  }
  const { user, training, chunks } = loaded;
  const totalParts = chunks.length;
  const stale = isNarrationStale(training);

  // Already narrated and still current: hand back a fresh link instead of
  // charging again. Audio from an earlier version of the text is treated as
  // absent, so the same flow re-synthesises it and spends one credit.
  if (training.audioPath && !stale) {
    const audioUrl = await deps.createUrl(training.audioPath);
    return json({
      totalParts,
      readyParts: [],
      nextMissing: null,
      alreadyComplete: true,
      audioUrl: audioUrl ?? undefined,
      creditsCharged: 0,
      message: "This lecture is already narrated, so no credit is needed.",
    });
  }

  let existing: number[];
  try {
    existing = await deps.listParts(user.id, training.id);
  } catch (error) {
    await reportError("Could not list narration parts.", error, {
      area: "api/train/narration",
      extra: { trainingId: training.id },
    });
    return json({ error: "Could not check which parts are ready." }, 500);
  }

  // Stale parts were narrated from the old text, so they are not reusable.
  const readyParts = stale
    ? []
    : existing.filter((index) => index < totalParts);
  const ready = new Set(readyParts);
  const missing = missingIndexes(totalParts, ready);

  return json({
    totalParts,
    readyParts,
    nextMissing: missing.length > 0 ? missing[0] : null,
    alreadyComplete: false,
    creditsCharged: 0,
  });
}

/**
 * POST /api/train/[id]/narration/part  body: { index }
 *
 * Synthesises exactly one chunk. If that part is already stored, the provider
 * is never called, so retries and double-clicks resume instead of re-billing.
 */
export async function synthesizeNarrationPart(
  id: string,
  request: Request,
  deps: NarrationDeps,
): Promise<Response> {
  const loaded = await loadNarration(id, deps);
  if (!loaded.ok) {
    return loaded.response;
  }
  const { user, training, chunks } = loaded;
  const totalParts = chunks.length;
  const stale = isNarrationStale(training);

  let body: { index?: unknown };
  try {
    body = (await request.json()) as { index?: unknown };
  } catch {
    return json({ error: "Send a JSON body with a part index." }, 400);
  }

  const index = body?.index;
  if (
    typeof index !== "number" ||
    !Number.isInteger(index) ||
    index < 0 ||
    index >= totalParts
  ) {
    return json(
      {
        error: `That part does not exist — this lecture has ${totalParts} part${
          totalParts === 1 ? "" : "s"
        }.`,
        totalParts,
      },
      400,
    );
  }

  let existing: number[];
  try {
    existing = await deps.listParts(user.id, training.id);
  } catch (error) {
    await reportError("Could not list narration parts.", error, {
      area: "api/train/narration",
      extra: { trainingId: training.id, index },
    });
    return json({ error: "Could not check which parts are ready." }, 500);
  }

  if (!stale && existing.includes(index)) {
    return json({ stored: true, cached: true, index, totalParts });
  }

  if (!deps.isConfigured()) {
    return json(
      {
        error:
          "Audio generation is not configured. Set TTS_API_KEY (or OPENAI_API_KEY) in your environment.",
        configured: false,
      },
      503,
    );
  }

  let audio: GeneratedAudio;
  try {
    audio = await deps.synthesize(chunks[index], {
      budgetMs: NARRATION_PART_BUDGET_MS,
      chunkIndex: index,
    });
  } catch (error) {
    if (error instanceof TtsConfigurationError) {
      return json({ error: error.message, configured: false }, 503);
    }

    const message =
      error instanceof Error ? error.message : "That part could not be narrated.";
    await reportError(
      `Narration part ${index + 1}/${totalParts} failed for training ${training.id}.`,
      error,
      {
        area: "api/train/narration",
        level: "warning",
        extra: { trainingId: training.id, index, totalParts },
      },
    );
    return json({ error: message, partIndex: index, totalParts }, 502);
  }

  // Parts are byte-joined, so a non-MP3 segment would corrupt the lecture.
  if (!/mpeg|mp3/i.test(audio.contentType)) {
    return json(
      {
        error: `The speech provider returned "${audio.contentType}" instead of MP3, so the segments cannot be joined. Use an MP3-capable provider, or leave TTS_BASE_URL unset.`,
        partIndex: index,
        totalParts,
      },
      502,
    );
  }

  try {
    await deps.upload(
      deps.partPath(user.id, training.id, index),
      audio.data,
      audio.contentType,
    );
  } catch (error) {
    await reportError(
      `Could not store narration part ${index + 1}/${totalParts} for training ${training.id}.`,
      error,
      {
        area: "api/train/narration",
        extra: { trainingId: training.id, index, totalParts },
      },
    );
    return json(
      { error: PART_UPLOAD_MESSAGE, partIndex: index, totalParts },
      502,
    );
  }

  return json({ stored: true, cached: false, index, totalParts });
}

async function safeRemove(deps: NarrationDeps, paths: string[]): Promise<void> {
  try {
    await deps.remove(paths);
  } catch (error) {
    await reportError("Could not remove narration audio objects.", error, {
      area: "api/train/narration",
      level: "warning",
    });
  }
}

/**
 * POST /api/train/[id]/narration/finalize
 *
 * Joins every part into the final lecture MP3, stores it, sets audioPath, and
 * only then spends one credit. If the charge fails the stored audio is rolled
 * back, so a user can never be charged without audio.
 */
export async function finalizeNarration(
  id: string,
  deps: NarrationDeps,
): Promise<Response> {
  const loaded = await loadNarration(id, deps);
  if (!loaded.ok) {
    return loaded.response;
  }
  const { user, training, chunks } = loaded;
  const totalParts = chunks.length;
  const stale = isNarrationStale(training);

  // A repeat finalise is harmless: return the existing audio without charging.
  // Stale audio is the exception — the user asked to re-narrate, so it must be
  // rebuilt and charged like any other narration.
  if (training.audioPath && !stale) {
    const audioUrl = await deps.createUrl(training.audioPath);
    return json({
      audioUrl: audioUrl ?? undefined,
      creditsCharged: 0,
      alreadyComplete: true,
    });
  }

  let existing: number[];
  try {
    existing = await deps.listParts(user.id, training.id);
  } catch (error) {
    await reportError("Could not list narration parts.", error, {
      area: "api/train/narration",
      extra: { trainingId: training.id },
    });
    return json({ error: "Could not check which parts are ready." }, 500);
  }

  // Parts are the state: stale ones were overwritten in place by the part
  // route, so whatever exists now is the current text's narration.
  const missing = missingIndexes(totalParts, new Set(existing));

  // Refuse before touching storage or credits: the client uses `missing` to
  // resume exactly the parts that still need narrating.
  if (missing.length > 0) {
    return json(
      {
        error: `Narration is not finished — ${missing.length} part${
          missing.length === 1 ? "" : "s"
        } still missing. Nothing was charged.`,
        missing,
        totalParts,
      },
      409,
    );
  }

  const partPaths = Array.from({ length: totalParts }, (_, index) =>
    deps.partPath(user.id, training.id, index),
  );
  // Also clean up any stale parts left from an earlier, longer lecture, so
  // they cannot be mistaken for the current narration state.
  const cleanupPaths = Array.from(
    new Set([
      ...partPaths,
      ...existing.map((index) => deps.partPath(user.id, training.id, index)),
    ]),
  );

  let segments: Buffer[];
  try {
    segments = await Promise.all(partPaths.map((path) => deps.download(path)));
  } catch (error) {
    await reportError("Could not read stored narration parts.", error, {
      area: "api/train/narration",
      extra: { trainingId: training.id },
    });
    return json(
      { error: "The narrated parts could not be read. Try again in a moment." },
      500,
    );
  }

  // Always join in index order, and strip each ID3 tag, exactly like the
  // single-shot generateAudio path. Then the final file is the plain
  // concatenation of the parts' payloads.
  const joined = joinMp3Segments(segments);
  const audioPath = deps.finalPath(user.id, training.id);

  let uploaded = false;
  let audioPathSet = false;

  // Re-narrating stale audio overwrites an object the user can already play.
  // If the rebuild fails, keep that row pointing at it rather than leaving the
  // training with no audio at all.
  const hadAudio = Boolean(training.audioPath);

  const rollback = async (): Promise<void> => {
    if (audioPathSet && !hadAudio) {
      try {
        await deps.setAudioPath(training.id, user.id, "");
      } catch (error) {
        await reportError("Could not roll back the training audio path.", error, {
          area: "api/train/narration",
          level: "warning",
          extra: { trainingId: training.id },
        });
      }
    }
    if (uploaded && !hadAudio) {
      await safeRemove(deps, [audioPath]);
    }
    // The parts are deliberately left in place so a retry needs no synthesis.
  };

  let audioUrl: string | null;
  try {
    await deps.upload(audioPath, joined, "audio/mpeg");
    uploaded = true;
    await deps.setAudioPath(training.id, user.id, audioPath);
    audioPathSet = true;
    audioUrl = await deps.createUrl(audioPath);
    if (!audioUrl) {
      throw new Error(
        "The audio was stored but no playback link could be created.",
      );
    }
  } catch (error) {
    await rollback();
    await reportError(`Could not finalise narration for training ${training.id}.`, error, {
      area: "api/train/narration",
      extra: { trainingId: training.id, bytes: joined.length },
    });
    return json(
      {
        error:
          error instanceof Error
            ? error.message
            : "The narrated audio could not be saved. Nothing was charged.",
      },
      500,
    );
  }

  // Upload + audioPath are committed before the charge. If the charge cannot
  // happen, undo both so the user is not left charged without audio.
  let purchaseId: string | null;
  try {
    purchaseId = await deps.consumeCredit();
  } catch (error) {
    await rollback();
    await reportError("Could not consume an audio credit.", error, {
      area: "api/train/narration",
    });
    return json(
      { error: "Could not check your credits. Please try again." },
      500,
    );
  }

  if (!purchaseId) {
    await rollback();
    return json(
      {
        error:
          "You have no narration credits. Buy a pass to add audio to this training.",
        needsPass: true,
      },
      402,
    );
  }

  // The audio is delivered and paid for; removing the parts is housekeeping.
  // A failure here must not turn a successful narration into an error.
  await safeRemove(deps, cleanupPaths);

  // The audio now describes the current text. A failed stamp must not turn a
  // successful, paid narration into an error: the user keeps what they paid for.
  try {
    await deps.setAudioGeneratedAt(training.id, user.id, new Date().toISOString());
  } catch (error) {
    await reportError("Could not stamp the narration timestamp.", error, {
      area: "api/train/narration",
      level: "warning",
      extra: { trainingId: training.id },
    });
  }

  return json({ audioUrl, creditsCharged: 1, totalParts });
}
