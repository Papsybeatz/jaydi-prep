import { chunkTextForSpeech } from "./chunkText";
import { reportError } from "../monitoring";

export type GeneratedAudio = {
  data: Buffer;
  contentType: string;
};

export class TtsConfigurationError extends Error {
  constructor(
    message = "Audio generation is not configured. Set TTS_API_KEY (or OPENAI_API_KEY) in your environment.",
  ) {
    super(message);
    this.name = "TtsConfigurationError";
  }
}

export class TtsGenerationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "TtsGenerationError";
  }
}

/**
 * gpt-4o-mini-tts accepts an `instructions` field, which is what lets the
 * free teaser and the paid narration share one consistent, human voice instead
 * of the browser's synthetic one. Older tts-1 / tts-1-hd models reject that
 * field, so it is only sent when the configured model supports it.
 */
export const DEFAULT_TTS_MODEL = "gpt-4o-mini-tts";
export const DEFAULT_TTS_VOICE = "alloy";
export const TTS_TONE_INSTRUCTIONS =
  "Warm, direct, spoken to one person preparing for an interview. Calm and confident, not a presenter or an advert.";

const TTS_TIMEOUT_MS = 60_000;

/** The narration route's maxDuration is 60s; never plan work past its budget. */
export const NARRATION_BUDGET_MS = 60_000;

/**
 * Stop starting work this far into the budget, leaving room to return a JSON
 * error (and refund the credit) instead of being killed mid-flight.
 */
export const NARRATION_DEADLINE_MS = 50_000;

/** How many extra attempts a transient failure gets. */
const MAX_TRANSIENT_RETRIES = 2;
/** Base backoff per retry attempt, in order: 1s, then 3s. */
const RETRY_DELAYS_MS = [1_000, 3_000];
/** Small jitter so parallel chunk retries do not thunder together. */
const RETRY_JITTER_MS = 250;
/** A Retry-After longer than this would blow the serverless budget. */
const MAX_RETRY_AFTER_MS = 10_000;

const QUOTA_MESSAGE =
  "The speech service rejected the request because the account has no remaining credit. Add billing credit to the speech provider, then try again.";
const RATE_LIMIT_MESSAGE =
  "The speech service is rate-limiting requests right now. Try again in a minute.";
const DEADLINE_MESSAGE =
  "Narration took too long to finish, so it was stopped. Try again in a moment.";

export type TtsRequestOptions = {
  /** Injectable so tests do not actually wait between retries. */
  sleep?: (ms: number) => Promise<void>;
  /** Injectable clock (epoch ms) so the deadline guard can be tested. */
  now?: () => number;
};

type RequestContext = Required<Pick<TtsRequestOptions, "sleep" | "now">> & {
  deadlineAt: number;
};

const env = (name: string): string => (process.env[name] || "").trim();

const trimBase = (base: string): string => base.replace(/\/+$/, "");

const defaultSleep = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms));

export type TtsConfig = {
  apiKey: string;
  baseUrl: string;
  model: string;
  voice: string;
};

/**
 * A remote provider needs a key; a local OpenAI-compatible server may not.
 * TTS_API_KEY wins, but OPENAI_API_KEY is the key most deployments already
 * hold, so it is accepted as the fallback.
 */
export function getTtsConfig(): TtsConfig | null {
  const apiKey = env("TTS_API_KEY") || env("OPENAI_API_KEY");
  const customBase = env("TTS_BASE_URL");

  if (!apiKey && !customBase) {
    return null;
  }

  return {
    apiKey,
    baseUrl: customBase || "https://api.openai.com/v1",
    model: env("TTS_MODEL") || DEFAULT_TTS_MODEL,
    voice: env("TTS_VOICE") || DEFAULT_TTS_VOICE,
  };
}

export function isTtsConfigured(): boolean {
  return getTtsConfig() !== null;
}

export function supportsInstructions(model: string): boolean {
  return /gpt-4o/i.test(model);
}

/**
 * Any OpenAI-compatible speech endpoint works here: OpenAI itself, or a
 * self-hosted server such as Kokoro-FastAPI, openedai-speech, LocalAI or
 * Speaches. Chunks are joined into a single file, and joining is only valid
 * for MP3, so MP3 is the only output format this code will assemble.
 */
function resolveTtsEndpoint(baseUrl: string): string {
  return `${trimBase(baseUrl)}/audio/speech`;
}

/**
 * Each chunk comes back as a standalone MP3 that may carry its own ID3v2 tag.
 * Concatenating the raw bodies would embed a tag mid-file, so strip the tag
 * from every chunk before joining them.
 */
export function stripId3v2(buffer: Buffer): Buffer {
  if (
    buffer.length < 10 ||
    buffer[0] !== 0x49 || // "I"
    buffer[1] !== 0x44 || // "D"
    buffer[2] !== 0x33 // "3"
  ) {
    return buffer;
  }

  const size =
    ((buffer[6] & 0x7f) << 21) |
    ((buffer[7] & 0x7f) << 14) |
    ((buffer[8] & 0x7f) << 7) |
    (buffer[9] & 0x7f);
  const end = 10 + size;

  return end < buffer.length ? buffer.subarray(end) : buffer;
}

/**
 * Join MP3 segments into one playable file. Every segment has its ID3v2 tag
 * removed first, because a tag in the middle of a file breaks playback. Kept
 * separate from generateAudio so the multi-request narration route assembles
 * stored parts with exactly the same rules as the single-shot path.
 */
export function joinMp3Segments(segments: Buffer[]): Buffer {
  return Buffer.concat(segments.map((segment) => stripId3v2(segment)));
}

/**
 * HTTP 429 is overloaded: `insufficient_quota` means the account is out of
 * credit and no amount of retrying will help, while `rate_limit_exceeded` is
 * transient. Keep them apart so the user is never told to retry a dead account.
 */
type SpeechFailureKind = "auth" | "quota" | "rate_limit" | "server" | "client";

type SpeechFailure = {
  kind: SpeechFailureKind;
  status: number;
  retryAfterMs?: number;
  providerCode?: string;
  providerType?: string;
  providerMessage?: string;
};

function parseProviderError(rawBody: string): {
  code: string;
  type: string;
  message: string;
} {
  const empty = { code: "", type: "", message: "" };
  if (!rawBody) {
    return empty;
  }

  try {
    const parsed = JSON.parse(rawBody) as {
      error?: { code?: unknown; type?: unknown; message?: unknown };
    };
    const providerError = parsed?.error;
    if (!providerError || typeof providerError !== "object") {
      return empty;
    }
    return {
      code: typeof providerError.code === "string" ? providerError.code : "",
      type: typeof providerError.type === "string" ? providerError.type : "",
      message:
        typeof providerError.message === "string" ? providerError.message : "",
    };
  } catch {
    // Not the OpenAI JSON shape: treat it as no parseable body, which makes a
    // 429 transient rather than an out-of-credit verdict.
    return empty;
  }
}

function parseRetryAfter(
  value: string | null | undefined,
  nowMs: number,
): number | undefined {
  if (!value) {
    return undefined;
  }

  const trimmed = value.trim();
  if (!trimmed) {
    return undefined;
  }

  const seconds = Number(trimmed);
  if (Number.isFinite(seconds)) {
    return Math.min(Math.max(seconds, 0) * 1000, MAX_RETRY_AFTER_MS);
  }

  const date = Date.parse(trimmed);
  if (Number.isFinite(date)) {
    return Math.min(Math.max(date - nowMs, 0), MAX_RETRY_AFTER_MS);
  }

  return undefined;
}

function classifyFailure(
  status: number,
  rawBody: string,
  headers: Headers | undefined,
  nowMs: number,
): SpeechFailure {
  if (status === 401 || status === 403) {
    return { kind: "auth", status };
  }

  if (status === 429) {
    const detail = parseProviderError(rawBody);
    const looksLikeQuota =
      detail.code === "insufficient_quota" ||
      /quota|billing|insufficient/i.test(`${detail.type} ${detail.message}`);

    return {
      kind: looksLikeQuota ? "quota" : "rate_limit",
      status,
      retryAfterMs: looksLikeQuota
        ? undefined
        : parseRetryAfter(headers?.get?.("retry-after"), nowMs),
      providerCode: detail.code || undefined,
      providerType: detail.type || undefined,
      providerMessage: detail.message || undefined,
    };
  }

  if (status >= 500) {
    return {
      kind: "server",
      status,
      retryAfterMs: parseRetryAfter(headers?.get?.("retry-after"), nowMs),
    };
  }

  return { kind: "client", status };
}

const isTransient = (failure: SpeechFailure): boolean =>
  failure.kind === "rate_limit" || failure.kind === "server";

function messageFor(failure: SpeechFailure): string {
  switch (failure.kind) {
    case "auth":
      return `The speech provider rejected the API key (${failure.status}). Check TTS_API_KEY or OPENAI_API_KEY.`;
    case "quota":
      return QUOTA_MESSAGE;
    case "rate_limit":
      return RATE_LIMIT_MESSAGE;
    case "server":
      return `The speech service returned an unexpected error (${failure.status}). Try again in a minute.`;
    default:
      return `The speech service rejected the request (${failure.status}). Try again.`;
  }
}

/**
 * Detail stays on the server: the client only ever sees the classified
 * message above, never the provider body or the key.
 */
async function logProviderFailure(
  failure: SpeechFailure,
  attempts: number,
  chunkIndex?: number,
): Promise<void> {
  const summary = `Speech provider failure: status ${failure.status}, kind ${failure.kind}${
    failure.providerCode ? `, code ${failure.providerCode}` : ""
  }${failure.providerType ? `, type ${failure.providerType}` : ""}`;
  await reportError(
    summary,
    new Error(
      `Speech provider rejected the request after ${attempts} attempt(s)${
        typeof chunkIndex === "number" ? ` on chunk ${chunkIndex + 1}` : ""
      }.`,
    ),
    {
      area: "tts.provider",
      level: isTransient(failure) ? "warning" : "error",
      extra: {
        status: failure.status,
        kind: failure.kind,
        attempts,
        chunkIndex,
        providerMessage: failure.providerMessage?.slice(0, 300),
      },
    },
  );
}

type AttemptOutcome =
  | { ok: true; data: Buffer; contentType: string }
  | { ok: false; failure: SpeechFailure };

async function attemptSpeech(
  text: string,
  config: TtsConfig,
  format: string,
  instructions: string | undefined,
  context: RequestContext,
): Promise<AttemptOutcome> {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (config.apiKey) {
    headers.Authorization = `Bearer ${config.apiKey}`;
  }

  const body: Record<string, string> = {
    model: config.model,
    voice: config.voice,
    response_format: format,
    input: text,
  };

  if (supportsInstructions(config.model)) {
    body.instructions = instructions || TTS_TONE_INSTRUCTIONS;
  }

  // Never let a single request outlive the overall narration budget.
  const remaining = Math.max(context.deadlineAt - context.now(), 1_000);
  const timeoutMs = Math.min(TTS_TIMEOUT_MS, remaining);
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(resolveTtsEndpoint(config.baseUrl), {
      method: "POST",
      headers,
      body: JSON.stringify(body),
      signal: controller.signal,
    });

    if (!response.ok) {
      const rawBody = await response.text().catch(() => "");
      return {
        ok: false,
        failure: classifyFailure(
          response.status,
          rawBody,
          response.headers,
          context.now(),
        ),
      };
    }

    return {
      ok: true,
      data: Buffer.from(await response.arrayBuffer()),
      contentType: response.headers?.get?.("content-type") || `audio/${format}`,
    };
  } catch (error) {
    if (error instanceof Error && error.name === "AbortError") {
      if (context.now() >= context.deadlineAt) {
        throw new TtsGenerationError(DEADLINE_MESSAGE);
      }
      throw new TtsGenerationError("The speech provider timed out.");
    }
    throw new TtsGenerationError(
      error instanceof Error ? error.message : "The speech provider request failed.",
    );
  } finally {
    clearTimeout(timeout);
  }
}

/**
 * One chunk, with bounded retries on transient failures only. Retries live
 * here so an already-synthesized chunk is never requested twice.
 */
async function requestSpeech(
  text: string,
  config: TtsConfig,
  format: string,
  instructions: string | undefined,
  context: RequestContext,
  chunkIndex?: number,
): Promise<{ data: Buffer; contentType: string }> {
  for (let attempt = 0; ; attempt += 1) {
    if (context.now() >= context.deadlineAt) {
      throw new TtsGenerationError(DEADLINE_MESSAGE);
    }

    const outcome = await attemptSpeech(text, config, format, instructions, context);
    if (outcome.ok) {
      return { data: outcome.data, contentType: outcome.contentType };
    }

    const { failure } = outcome;
    if (!isTransient(failure) || attempt >= MAX_TRANSIENT_RETRIES) {
      await logProviderFailure(failure, attempt + 1, chunkIndex);
      throw new TtsGenerationError(messageFor(failure));
    }

    const baseDelay =
      RETRY_DELAYS_MS[Math.min(attempt, RETRY_DELAYS_MS.length - 1)];
    const delay =
      failure.retryAfterMs ??
      baseDelay + Math.floor(Math.random() * RETRY_JITTER_MS);

    // Starting another wait we cannot finish is pointless; fail cleanly so the
    // route can refund rather than being killed by the platform.
    if (context.now() + delay >= context.deadlineAt) {
      await logProviderFailure(failure, attempt + 1, chunkIndex);
      throw new TtsGenerationError(DEADLINE_MESSAGE);
    }

    await context.sleep(delay);
  }
}

function createContext(
  options: TtsRequestOptions | undefined,
  budgetMs: number = NARRATION_DEADLINE_MS,
): RequestContext {
  const now = options?.now ?? Date.now;
  return {
    sleep: options?.sleep ?? defaultSleep,
    now,
    deadlineAt: now() + budgetMs,
  };
}

/**
 * Synthesize a short piece of text as ONE request. The teaser uses this so it
 * never has to join segments, and therefore never needs the join safeguards.
 */
export async function synthesizeSpeech(
  text: string,
  options?: TtsRequestOptions & { instructions?: string; budgetMs?: number },
): Promise<GeneratedAudio> {
  const config = getTtsConfig();
  if (!config) {
    throw new TtsConfigurationError();
  }

  const format = (env("TTS_FORMAT") || "mp3").toLowerCase();
  if (format !== "mp3") {
    throw new TtsConfigurationError(
      `TTS_FORMAT is "${format}". Lecture audio is assembled from multiple requests, and only MP3 segments join cleanly. Set TTS_FORMAT=mp3 or leave it unset.`,
    );
  }

  const input = text.trim();
  if (!input) {
    throw new TtsGenerationError("There is no lecture text to narrate.");
  }

  const context = createContext(options, options?.budgetMs);
  const segment = await requestSpeech(
    input,
    config,
    format,
    options?.instructions,
    context,
  );
  return { data: stripId3v2(segment.data), contentType: segment.contentType };
}

export async function generateAudio(
  text: string,
  options?: TtsRequestOptions & { budgetMs?: number },
): Promise<GeneratedAudio> {
  const config = getTtsConfig();
  if (!config) {
    throw new TtsConfigurationError();
  }

  const format = (env("TTS_FORMAT") || "mp3").toLowerCase();
  if (format !== "mp3") {
    throw new TtsConfigurationError(
      `TTS_FORMAT is "${format}". Lecture audio is assembled from multiple requests, and only MP3 segments join cleanly. Set TTS_FORMAT=mp3 or leave it unset.`,
    );
  }

  const chunks = chunkTextForSpeech(text);
  if (chunks.length === 0) {
    throw new TtsGenerationError("There is no lecture text to narrate.");
  }

  // One clock for the whole narration, so the budget covers every chunk.
  const context = createContext(options, options?.budgetMs);

  const parts: Buffer[] = [];
  let contentType = "audio/mpeg";

  for (let index = 0; index < chunks.length; index += 1) {
    const segment = await requestSpeech(
      chunks[index],
      config,
      format,
      undefined,
      context,
      index,
    );
    if (index === 0) {
      contentType = segment.contentType;
      // Guard against a provider silently returning WAV or OGG, which cannot
      // be byte-joined with MP3 without producing corrupt audio.
      if (chunks.length > 1 && !/mpeg|mp3/i.test(contentType)) {
        throw new TtsGenerationError(
          `The speech provider returned "${contentType}" instead of MP3, so the segments cannot be joined. Use an MP3-capable provider, or leave TTS_BASE_URL unset.`,
        );
      }
    }
    parts.push(stripId3v2(segment.data));
  }

  return { data: Buffer.concat(parts), contentType };
}
