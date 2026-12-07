import { chunkTextForSpeech } from "./chunkText";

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

const env = (name: string): string => (process.env[name] || "").trim();

const trimBase = (base: string): string => base.replace(/\/+$/, "");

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
function stripId3v2(buffer: Buffer): Buffer {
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

async function requestSpeech(
  text: string,
  config: TtsConfig,
  format: string,
  instructions?: string,
): Promise<{ data: Buffer; contentType: string }> {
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

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), TTS_TIMEOUT_MS);

  try {
    const response = await fetch(resolveTtsEndpoint(config.baseUrl), {
      method: "POST",
      headers,
      body: JSON.stringify(body),
      signal: controller.signal,
    });

    if (!response.ok) {
      const detail = await response.text().catch(() => "");
      if (response.status === 401 || response.status === 403) {
        throw new TtsGenerationError(
          `The speech provider rejected the API key (${response.status}). Check TTS_API_KEY or OPENAI_API_KEY.`,
        );
      }
      if (response.status === 429) {
        throw new TtsGenerationError(
          "The speech provider is rate-limiting requests (429). Please try again in a moment.",
        );
      }
      throw new TtsGenerationError(
        `The speech provider returned ${response.status}. ${detail.slice(0, 200)}`.trim(),
      );
    }

    return {
      data: Buffer.from(await response.arrayBuffer()),
      contentType: response.headers?.get?.("content-type") || `audio/${format}`,
    };
  } catch (error) {
    if (error instanceof TtsGenerationError) {
      throw error;
    }
    if (error instanceof Error && error.name === "AbortError") {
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
 * Synthesize a short piece of text as ONE request. The teaser uses this so it
 * never has to join segments, and therefore never needs the join safeguards.
 */
export async function synthesizeSpeech(
  text: string,
  options?: { instructions?: string },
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

  const segment = await requestSpeech(input, config, format, options?.instructions);
  return { data: stripId3v2(segment.data), contentType: segment.contentType };
}

export async function generateAudio(text: string): Promise<GeneratedAudio> {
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

  const parts: Buffer[] = [];
  let contentType = "audio/mpeg";

  for (let index = 0; index < chunks.length; index += 1) {
    const segment = await requestSpeech(chunks[index], config, format);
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
