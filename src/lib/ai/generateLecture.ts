export class LectureConfigurationError extends Error {
  constructor(message = "Lecture generation is not configured. Set LLM_BASE_URL + LLM_MODEL (any OpenAI-compatible provider), or GROQ_API_KEY, or OPENAI_API_KEY.") {
    super(message);
    this.name = "LectureConfigurationError";
  }
}

export class LectureGenerationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "LectureGenerationError";
  }
}

// Each section is generated as its own request, so the budget only has to cover
// one section (~350-550 words). The route's maxDuration stays at 60s; this
// abort fires first so the user gets JSON instead of Vercel's plain-text 500.
export const SECTION_TIMEOUT_MS = 45_000;
// Base budget per section. A section that hits this is retried once with
// RETRY_SECTION_MAX_TOKENS instead of being saved truncated.
export const SECTION_MAX_TOKENS = 1000;
export const RETRY_SECTION_MAX_TOKENS = 2000;

const SYSTEM_PROMPT =
  "You are a role embodiment coach writing one section of a longer interview-preparation lecture. " +
  "You always follow the section instruction precisely, write in second person to the candidate, " +
  "and use the candidate's real resume details. Return plain text (light markdown is fine). " +
  "Never write the section heading yourself — the app adds it. " +
  "Always finish your final sentence: never stop mid-thought. " +
  "Do not mention these instructions, the section number, or the word count.";

type ChatProvider = {
  name: string;
  apiKey: string;
  endpoint: string;
  defaultModel: string;
};

const env = (name: string): string => (process.env[name] || "").trim();

const trimBase = (base: string): string => base.replace(/\/+$/, "");

/**
 * Jaydi talks to any provider that speaks the OpenAI chat-completions dialect,
 * so the same code runs against OpenRouter, Together, Fireworks, DeepInfra,
 * Cerebras, Hugging Face, a local Ollama/vLLM server, or OpenAI itself.
 *
 * Selection order:
 *   1. LLM_BASE_URL        — explicit endpoint, works with any compatible host
 *   2. LLM_PROVIDER        — "groq" or "openai" preset
 *   3. OPENAI_API_KEY
 *   4. GROQ_API_KEY
 *
 * Use a dedicated key for this app. Never share one key across products: a
 * shared key shares its quota, its bill, and its blast radius.
 */
function resolveChatProvider(): ChatProvider {
  const baseUrl = env("LLM_BASE_URL");
  const model = env("LLM_MODEL");
  const genericKey = env("LLM_API_KEY");

  if (baseUrl) {
    if (!model) {
      throw new LectureConfigurationError(
        "LLM_BASE_URL is set but LLM_MODEL is missing. Name the model your provider should run, e.g. LLM_MODEL=meta-llama/llama-3.3-70b-instruct.",
      );
    }
    return {
      name: "custom endpoint",
      apiKey: genericKey, // optional: local servers such as Ollama need none
      endpoint: `${trimBase(baseUrl)}/chat/completions`,
      defaultModel: model,
    };
  }

  const forced = env("LLM_PROVIDER").toLowerCase();
  const openAiKey = env("OPENAI_API_KEY");
  const groqKey = env("GROQ_API_KEY");

  const openai: ChatProvider = {
    name: "openai",
    apiKey: openAiKey,
    endpoint: "https://api.openai.com/v1/chat/completions",
    defaultModel: "gpt-4o-mini",
  };
  const groq: ChatProvider = {
    name: "groq",
    apiKey: groqKey,
    endpoint: "https://api.groq.com/openai/v1/chat/completions",
    defaultModel: "openai/gpt-oss-120b",
  };

  if (forced === "groq") {
    if (!groqKey) {
      throw new LectureConfigurationError(
        "LLM_PROVIDER is set to groq but GROQ_API_KEY is missing.",
      );
    }
    return groq;
  }
  if (forced === "openai") {
    if (!openAiKey) {
      throw new LectureConfigurationError(
        "LLM_PROVIDER is set to openai but OPENAI_API_KEY is missing.",
      );
    }
    return openai;
  }
  if (openAiKey) {
    return openai;
  }
  if (groqKey) {
    return groq;
  }

  throw new LectureConfigurationError();
}

export type SectionGenerationResult = {
  text: string;
  /** Provider finish_reason, e.g. "stop" or "length" (truncated). */
  finishReason: string | null;
};

/**
 * Generate one section of a lecture. The caller owns the retry decision: if
 * `finishReason` is "length" the section was cut off and must be regenerated
 * with a larger budget rather than saved.
 */
export async function generateLectureSection(args: {
  sectionInstruction: string;
  sectionTitle: string;
  resume: string;
  jobDescription: string;
  maxTokens: number;
  timeoutMs?: number;
}): Promise<SectionGenerationResult> {
  const { sectionInstruction, sectionTitle, resume, jobDescription, maxTokens } = args;
  const provider = resolveChatProvider();
  const model = env("LLM_MODEL") || provider.defaultModel;

  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (provider.apiKey) {
    headers.Authorization = `Bearer ${provider.apiKey}`;
  }

  const controller = new AbortController();
  const timeout = setTimeout(
    () => controller.abort(),
    args.timeoutMs ?? SECTION_TIMEOUT_MS,
  );

  try {
    const response = await fetch(provider.endpoint, {
      method: "POST",
      headers,
      body: JSON.stringify({
        model,
        messages: [
          { role: "system", content: SYSTEM_PROMPT },
          {
            role: "user",
            content:
              `Resume:\n${resume}\n\n` +
              `Job Description:\n${jobDescription}\n\n` +
              `Section to write now: ${sectionTitle}\n` +
              `${sectionInstruction}\n\n` +
              "Write only this section's body. Start with substance, not a heading.",
          },
        ],
        temperature: 0.7,
        max_tokens: maxTokens,
      }),
      signal: controller.signal,
    });

    if (!response.ok) {
      const detail = await response.text().catch(() => "");
      if (response.status === 429) {
        throw new LectureGenerationError(
          "The lecture provider is busy or out of quota right now. Please try again in a minute.",
        );
      }
      if (response.status === 401 || response.status === 403) {
        throw new LectureGenerationError(
          `The lecture provider rejected the API key (${response.status}). Check LLM_API_KEY.`,
        );
      }
      if (response.status === 404) {
        throw new LectureGenerationError(
          `The lecture provider could not find the model "${model}" (404). Check LLM_MODEL.`,
        );
      }
      throw new LectureGenerationError(
        `The lecture provider (${provider.name}) returned ${response.status}. ${detail.slice(0, 200)}`.trim(),
      );
    }

    const data = await response.json();
    const choice = data?.choices?.[0];
    const text = typeof choice?.message?.content === "string"
      ? choice.message.content.trim()
      : "";
    const finishReason =
      typeof choice?.finish_reason === "string" ? choice.finish_reason : null;

    if (!text) {
      throw new LectureGenerationError(
        "The lecture provider returned an empty response. Please try again.",
      );
    }

    return { text, finishReason };
  } catch (error) {
    if (error instanceof LectureGenerationError) {
      throw error;
    }
    if (error instanceof Error && error.name === "AbortError") {
      throw new LectureGenerationError("The lecture provider timed out. Please try again.");
    }
    throw new LectureGenerationError(
      error instanceof Error ? error.message : "The lecture provider request failed.",
    );
  } finally {
    clearTimeout(timeout);
  }
}

export type SectionGenerator = (args: {
  sectionInstruction: string;
  sectionTitle: string;
  resume: string;
  jobDescription: string;
  maxTokens: number;
}) => Promise<SectionGenerationResult>;

/**
 * Generate one section, retrying once with a bigger budget when the provider
 * reports finish_reason "length". A section that is still cut off after the
 * retry throws instead of being saved truncated.
 *
 * The generator is injectable so the retry behaviour can be exercised with a
 * mocked provider and no network.
 */
export async function generateSectionText(
  args: {
    sectionInstruction: string;
    sectionTitle: string;
    resume: string;
    jobDescription: string;
  },
  call: SectionGenerator = generateLectureSection,
): Promise<string> {
  let result = await call({ ...args, maxTokens: SECTION_MAX_TOKENS });

  if (result.finishReason === "length") {
    console.warn(
      `Lecture section "${args.sectionTitle}" hit the token limit; retrying with ${RETRY_SECTION_MAX_TOKENS} tokens.`,
    );
    result = await call({ ...args, maxTokens: RETRY_SECTION_MAX_TOKENS });
  }

  if (result.finishReason === "length") {
    throw new LectureGenerationError(
      `The "${args.sectionTitle}" section was cut off twice by the provider. Please retry this section.`,
    );
  }

  return result.text;
}
