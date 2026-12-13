import { TtsConfigurationError, type GeneratedAudio } from "./generateAudio";
import type { LimitEvaluation } from "../limits";
import { reportError } from "../monitoring";

/**
 * The free teaser is the first few minutes of the real narration, in the same
 * voice as the paid audio. About 2,600 characters is roughly three minutes of
 * speech — long enough to judge the voice, short enough to stay a teaser.
 */
export const TEASER_MAX_CHARS = 2600;

export type TeaserAudio = GeneratedAudio;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Truncate lecture text to the teaser length on a natural boundary. Prefer a
 * sentence end in the latter half of the budget, then a word boundary, and
 * only fall back to a hard cut for pathological text with no spaces.
 */
export function teaserText(text: string, maxChars: number = TEASER_MAX_CHARS): string {
  const normalized = text
    .replace(/\r\n?/g, "\n")
    .replace(/[ \t]+/g, " ")
    .trim();

  if (!normalized) {
    return "";
  }
  if (normalized.length <= maxChars) {
    return normalized;
  }

  const slice = normalized.slice(0, maxChars);
  const floor = Math.floor(maxChars / 2);
  let cut = -1;

  for (let index = slice.length - 1; index >= floor; index -= 1) {
    const char = slice[index];
    const endsSentence = char === "." || char === "!" || char === "?";
    const next = normalized[index + 1];
    if (endsSentence && (next === undefined || /\s/.test(next))) {
      cut = index + 1;
      break;
    }
  }

  if (cut < 0) {
    cut = slice.lastIndexOf(" ");
    if (cut < floor) {
      cut = maxChars;
    }
  }

  return normalized.slice(0, cut).trim();
}

export type TeaserStore = {
  exists(path: string): Promise<boolean>;
  createUrl(path: string): Promise<string | null>;
  upload(path: string, data: Buffer, contentType: string): Promise<void>;
};

export type TeaserDeps = {
  getUser(): Promise<{ id: string } | null>;
  getTraining(
    id: string,
    userId: string,
  ): Promise<{ id: string; lectureText: string } | null>;
  store: TeaserStore;
  isConfigured(): boolean;
  synthesize(text: string): Promise<TeaserAudio>;
  teaserPath(userId: string, trainingId: string): string;
  /** Optional daily cost cap, consulted only when synthesis is about to run. */
  checkTeaserBudget?(userId: string): Promise<LimitEvaluation>;
  /** Optional: record a synthesis so the cap can count it next time. */
  recordTeaserSynthesis?(userId: string, trainingId: string): Promise<void>;
};

const json = (body: unknown, status: number): Response =>
  Response.json(body, { status });

/**
 * Resolve a training's teaser audio, synthesizing it only the first time.
 * One fixed object path per (user, training) is the cache: a second request
 * signs the stored object and never calls the provider again.
 */
export async function handleTeaser(id: string, deps: TeaserDeps): Promise<Response> {
  try {
    if (!UUID.test(id)) {
      return json({ error: "Training not found." }, 404);
    }

    let user: { id: string } | null;
    try {
      user = await deps.getUser();
    } catch (error) {
      await reportError("Could not validate session for a teaser.", error, {
        area: "tts.teaser",
      });
      return json({ error: "Could not verify your session." }, 500);
    }
    if (!user) {
      return json({ error: "Sign in to hear a preview of this lecture." }, 401);
    }

    let training: { id: string; lectureText: string } | null;
    try {
      training = await deps.getTraining(id, user.id);
    } catch (error) {
      await reportError("Could not load the training for a teaser.", error, {
        area: "tts.teaser",
      });
      return json({ error: "Could not load this training." }, 500);
    }
    if (!training) {
      return json({ error: "Training not found." }, 404);
    }

    const path = deps.teaserPath(user.id, training.id);

    try {
      if (await deps.store.exists(path)) {
        const cachedUrl = await deps.store.createUrl(path);
        if (cachedUrl) {
          return json({ audioUrl: cachedUrl, cached: true }, 200);
        }
        return json(
          { error: "The preview exists but could not be prepared for playback." },
          500,
        );
      }
    } catch (error) {
      await reportError("Could not check for a stored teaser.", error, {
        area: "tts.teaser",
        level: "warning",
      });
      return json({ error: "Could not check for an existing preview." }, 500);
    }

    if (!deps.isConfigured()) {
      return json(
        {
          error: "Narrated previews are not configured on this deployment.",
          configured: false,
        },
        503,
      );
    }

    const text = teaserText(training.lectureText);
    if (!text) {
      return json({ error: "This lecture has no text to preview." }, 400);
    }

    // Cached plays above cost nothing, so the cap is only checked here, right
    // before a synthesis that would spend money. One teaser is stored per
    // training, so this is the second line of defence behind the training cap.
    if (deps.checkTeaserBudget) {
      let budget: LimitEvaluation;
      try {
        budget = await deps.checkTeaserBudget(user.id);
      } catch (error) {
        await reportError("Could not check the daily teaser budget.", error, {
          area: "tts.teaser",
          level: "warning",
        });
        budget = { allowed: true, limit: 0 };
      }
      if (!budget.allowed) {
        return json(
          {
            error: budget.message,
            limit: budget.limit,
            retryAfter: budget.retryAfter,
            configured: true,
          },
          429,
        );
      }
    }

    let audio: TeaserAudio;
    try {
      audio = await deps.synthesize(text);
    } catch (error) {
      if (error instanceof TtsConfigurationError) {
        return json({ error: error.message, configured: false }, 503);
      }
      await reportError(`Teaser synthesis failed for training ${training.id}.`, error, {
        area: "tts.teaser",
        extra: { trainingId: training.id },
      });
      return json(
        {
          error:
            error instanceof Error
              ? error.message
              : "The narrated preview could not be generated.",
          configured: true,
        },
        502,
      );
    }

    try {
      await deps.store.upload(path, audio.data, audio.contentType);
    } catch (error) {
      await reportError("Could not store the teaser audio.", error, {
        area: "tts.teaser",
      });
      return json({ error: "The preview was generated but could not be saved." }, 500);
    }

    if (deps.recordTeaserSynthesis) {
      try {
        await deps.recordTeaserSynthesis(user.id, training.id);
      } catch (error) {
        await reportError("Could not record the teaser synthesis.", error, {
          area: "tts.teaser",
          level: "warning",
        });
      }
    }

    const audioUrl = await deps.store.createUrl(path);
    if (!audioUrl) {
      return json({ error: "The preview was saved but no playback link could be created." }, 500);
    }

    return json({ audioUrl, cached: false }, 200);
  } catch (error) {
    await reportError("Unexpected teaser failure.", error, { area: "tts.teaser" });
    return json({ error: "The narrated preview could not be prepared." }, 500);
  }
}
