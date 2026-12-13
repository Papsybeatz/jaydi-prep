import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";

const require = createRequire(import.meta.url);
const dist = process.env.JAYDI_TTS_TEST_DIST || "/tmp/jaydi-test-tts";

const {
  synthesizeSpeech,
  generateAudio,
  isTtsConfigured,
  TtsGenerationError,
  NARRATION_DEADLINE_MS,
} = require(`${dist}/lib/tts/generateAudio.js`);
const { teaserText, handleTeaser, TEASER_MAX_CHARS } = require(
  `${dist}/lib/tts/teaser.js`,
);
const { handleAnalyticsEvent, ANALYTICS_EVENTS } = require(
  `${dist}/lib/analytics/events.js`,
);
const { getBottomPromptContent } = require(
  `${dist}/app/training/[id]/bottom-prompt-copy.js`,
);

const TRAINING_ID = "11111111-1111-4111-8111-111111111111";
const USER_ID = "22222222-2222-4222-8222-222222222222";

const realFetch = globalThis.fetch;

function resetTtsEnv() {
  for (const name of [
    "TTS_API_KEY",
    "OPENAI_API_KEY",
    "TTS_BASE_URL",
    "TTS_MODEL",
    "TTS_VOICE",
    "TTS_FORMAT",
  ]) {
    delete process.env[name];
  }
}

function mockFetch(handler) {
  const calls = [];
  globalThis.fetch = async (url, init) => {
    calls.push({ url: String(url), init });
    return handler(url, init);
  };
  return calls;
}

function mp3Response() {
  return new Response(new Uint8Array([0x49, 0x44, 0x33, 1, 2, 3, 4, 5, 6, 7, 8]), {
    status: 200,
    headers: { "content-type": "audio/mpeg" },
  });
}

function makeDeps({ store, synthesize, configured } = {}) {
  const objects = store ?? new Map();
  const synthesized = [];
  const deps = {
    getUser: async () => ({ id: USER_ID }),
    getTraining: async () => ({ id: TRAINING_ID, lectureText: longLecture() }),
    teaserPath: (userId, trainingId) => `${userId}/${trainingId}-teaser.mp3`,
    isConfigured: configured ?? (() => isTtsConfigured()),
    synthesize:
      synthesize ??
      (async (text) => {
        synthesized.push(text);
        return synthesizeSpeech(text);
      }),
    store: {
      exists: async (path) => objects.has(path),
      createUrl: async (path) =>
        objects.has(path) ? `https://example.test/${path}` : null,
      upload: async (path, data) => {
        objects.set(path, data);
      },
    },
  };
  return { deps, objects, synthesized };
}

function longLecture() {
  return Array.from(
    { length: 200 },
    (_, index) =>
      `Sentence ${index + 1} explains one part of the role clearly and calmly.`,
  ).join(" ");
}

test.afterEach(() => {
  globalThis.fetch = realFetch;
  resetTtsEnv();
});

// --- (a) model + instructions ------------------------------------------------

test("teaser synthesis uses gpt-4o-mini-tts and sends instructions", async () => {
  resetTtsEnv();
  process.env.TTS_API_KEY = "test-key";

  const calls = mockFetch(() => mp3Response());
  await synthesizeSpeech("A short piece of lecture text.");

  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, "https://api.openai.com/v1/audio/speech");
  assert.equal(calls[0].init.headers.Authorization, "Bearer test-key");

  const body = JSON.parse(calls[0].init.body);
  assert.equal(body.model, "gpt-4o-mini-tts");
  assert.equal(typeof body.instructions, "string");
  assert.match(body.instructions, /Warm, direct/);
  assert.equal(body.input, "A short piece of lecture text.");
  assert.equal(body.response_format, "mp3");
});

test("OPENAI_API_KEY is the fallback key and TTS_BASE_URL overrides the base", async () => {
  resetTtsEnv();
  process.env.OPENAI_API_KEY = "openai-key";
  process.env.TTS_BASE_URL = "https://speech.example.test/v1/";

  const calls = mockFetch(() => mp3Response());
  await synthesizeSpeech("Hello.");

  assert.equal(calls[0].url, "https://speech.example.test/v1/audio/speech");
  assert.equal(calls[0].init.headers.Authorization, "Bearer openai-key");
  assert.equal(JSON.parse(calls[0].init.body).model, "gpt-4o-mini-tts");
});

test("an explicitly configured tts-1 does not receive an instructions field", async () => {
  resetTtsEnv();
  process.env.TTS_API_KEY = "test-key";
  process.env.TTS_MODEL = "tts-1";

  const calls = mockFetch(() => mp3Response());
  await synthesizeSpeech("Hello.");

  const body = JSON.parse(calls[0].init.body);
  assert.equal(body.model, "tts-1");
  assert.equal(body.instructions, undefined);
});

// --- (b) teaser truncation ---------------------------------------------------

test("teaser input is <= 2,600 chars and ends on a sentence boundary", () => {
  const source = longLecture();
  const teaser = teaserText(source);

  assert.ok(teaser.length > 0);
  assert.ok(teaser.length <= TEASER_MAX_CHARS, `got ${teaser.length}`);
  assert.match(teaser, /[.!?]$/);
  assert.ok(source.startsWith(teaser));
  assert.ok(
    teaser.length >= TEASER_MAX_CHARS * 0.8,
    "the teaser should use most of the character budget",
  );
});

// --- (c) bucket cache prevents re-synthesis ---------------------------------

test("a second teaser request reuses the stored object without another synthesize call", async () => {
  resetTtsEnv();
  process.env.TTS_API_KEY = "test-key";
  const calls = mockFetch(() => mp3Response());
  const { deps, objects } = makeDeps();

  const first = await handleTeaser(TRAINING_ID, deps);
  assert.equal(first.status, 200);
  const firstBody = await first.json();
  assert.equal(firstBody.cached, false);
  assert.equal(calls.length, 1);
  assert.equal(objects.size, 1);

  const second = await handleTeaser(TRAINING_ID, deps);
  assert.equal(second.status, 200);
  const secondBody = await second.json();
  assert.equal(secondBody.cached, true);
  assert.equal(secondBody.audioUrl, firstBody.audioUrl);
  assert.equal(calls.length, 1, "cached play must not call the provider");
});

// --- (d) provider failures are readable JSON --------------------------------

test("provider 401 surfaces a readable JSON error, never an empty body", async () => {
  resetTtsEnv();
  process.env.TTS_API_KEY = "test-key";
  mockFetch(
    () =>
      new Response("provider detail", {
        status: 401,
        headers: { "content-type": "text/plain" },
      }),
  );

  const { deps } = makeDeps();
  const response = await handleTeaser(TRAINING_ID, deps);

  assert.equal(response.status, 502);
  const body = await response.json();
  assert.equal(typeof body.error, "string");
  assert.ok(body.error.length > 0);
  assert.equal(body.configured, true);
  assert.match(body.error, /401|API key/);
});

// --- (f) 429 classification + bounded retries -------------------------------

function fastSpeechOptions() {
  const sleeps = [];
  return {
    sleeps,
    options: {
      sleep: async (ms) => {
        sleeps.push(ms);
      },
      now: () => 0,
    },
  };
}

function rateLimitResponse(headers = {}) {
  return Response.json(
    {
      error: {
        message: "Rate limit reached for requests.",
        type: "requests",
        code: "rate_limit_exceeded",
      },
    },
    { status: 429, headers },
  );
}

function quotaResponse() {
  return Response.json(
    {
      error: {
        message:
          "You exceeded your current quota, please check your plan and billing details.",
        type: "insufficient_quota",
        code: "insufficient_quota",
      },
    },
    { status: 429 },
  );
}

test("429 insufficient_quota is final: one request, no retry, credit message", async () => {
  resetTtsEnv();
  process.env.TTS_API_KEY = "test-key";

  const calls = mockFetch(() => quotaResponse());
  const { sleeps, options } = fastSpeechOptions();

  await assert.rejects(
    () => synthesizeSpeech("Hello.", options),
    (error) => {
      assert.ok(error instanceof TtsGenerationError);
      assert.match(error.message, /no remaining credit/i);
      assert.match(error.message, /billing credit/i);
      // Never echo the provider body to the caller.
      assert.doesNotMatch(error.message, /exceeded your current quota/i);
      return true;
    },
  );

  assert.equal(calls.length, 1, "quota exhaustion must not be retried");
  assert.equal(sleeps.length, 0, "no backoff sleep on a non-transient 429");
});

test("429 rate_limit retries once and returns the audio on the second attempt", async () => {
  resetTtsEnv();
  process.env.TTS_API_KEY = "test-key";

  let attempt = 0;
  const calls = mockFetch(() => {
    attempt += 1;
    return attempt === 1 ? rateLimitResponse() : mp3Response();
  });
  const { sleeps, options } = fastSpeechOptions();

  const audio = await synthesizeSpeech("Hello.", options);

  assert.equal(calls.length, 2);
  assert.equal(sleeps.length, 1);
  assert.ok(sleeps[0] >= 1000 && sleeps[0] < 1300);
  assert.ok(audio.data.length > 0);
  assert.equal(audio.contentType, "audio/mpeg");
});

test("429 rate_limit three times stops after three requests with the rate-limit message", async () => {
  resetTtsEnv();
  process.env.TTS_API_KEY = "test-key";

  const calls = mockFetch(() => rateLimitResponse());
  const { sleeps, options } = fastSpeechOptions();

  await assert.rejects(
    () => synthesizeSpeech("Hello.", options),
    (error) => {
      assert.ok(error instanceof TtsGenerationError);
      assert.match(error.message, /rate-limiting requests right now/i);
      assert.match(error.message, /try again in a minute/i);
      assert.doesNotMatch(error.message, /429/);
      assert.doesNotMatch(error.message, /insufficient_quota/);
      return true;
    },
  );

  assert.equal(calls.length, 3, "one initial attempt plus two retries");
  assert.equal(sleeps.length, 2);
});

test("Retry-After is honoured and capped, and later retries fall back to backoff", async () => {
  resetTtsEnv();
  process.env.TTS_API_KEY = "test-key";

  let attempt = 0;
  const calls = mockFetch(() => {
    attempt += 1;
    if (attempt === 1) {
      return rateLimitResponse({ "Retry-After": "7" });
    }
    if (attempt === 2) {
      return rateLimitResponse({ "Retry-After": "120" });
    }
    return mp3Response();
  });
  const { sleeps, options } = fastSpeechOptions();

  await synthesizeSpeech("Hello.", options);

  assert.equal(calls.length, 3);
  assert.deepEqual(sleeps, [7000, 10000], "seconds honoured, then capped at 10s");
});

test("Retry-After as an HTTP date is converted to a wait", async () => {
  resetTtsEnv();
  process.env.TTS_API_KEY = "test-key";

  let attempt = 0;
  const calls = mockFetch(() => {
    attempt += 1;
    return attempt === 1
      ? rateLimitResponse({ "Retry-After": "Thu, 01 Jan 1970 00:00:05 GMT" })
      : mp3Response();
  });
  const { sleeps, options } = fastSpeechOptions();

  await synthesizeSpeech("Hello.", options);

  assert.equal(calls.length, 2);
  assert.deepEqual(sleeps, [5000]);
});

test("a 401 is never retried", async () => {
  resetTtsEnv();
  process.env.TTS_API_KEY = "test-key";

  const calls = mockFetch(
    () => new Response("nope", { status: 401, headers: { "content-type": "text/plain" } }),
  );
  const { sleeps, options } = fastSpeechOptions();

  await assert.rejects(
    () => synthesizeSpeech("Hello.", options),
    (error) => {
      assert.ok(error instanceof TtsGenerationError);
      assert.match(error.message, /API key/);
      assert.match(error.message, /401/);
      return true;
    },
  );

  assert.equal(calls.length, 1);
  assert.equal(sleeps.length, 0);
});

test("a 5xx is retried, and retries stay per chunk", async () => {
  resetTtsEnv();
  process.env.TTS_API_KEY = "test-key";

  const firstChunk = "Alpha ".repeat(600);
  const secondChunk = "Bravo ".repeat(600);
  const text = `${firstChunk}\n\n${secondChunk}`;

  let attempt = 0;
  const calls = mockFetch(() => {
    attempt += 1;
    if (attempt === 1) {
      return mp3Response();
    }
    if (attempt === 2) {
      return new Response("boom", { status: 503 });
    }
    return mp3Response();
  });
  const { sleeps, options } = fastSpeechOptions();

  await generateAudio(text, options);

  assert.equal(calls.length, 3, "chunk 1 once, chunk 2 twice");
  const inputs = calls.map((call) => JSON.parse(call.init.body).input);
  assert.ok(inputs[0].includes("Alpha"));
  assert.ok(inputs[1].includes("Bravo"));
  assert.equal(inputs[1], inputs[2], "the already-synthesized chunk is not re-requested");
  assert.equal(sleeps.length, 1);
});

test("the deadline guard stops work before the serverless budget runs out", async () => {
  resetTtsEnv();
  process.env.TTS_API_KEY = "test-key";

  let clock = 0;
  const calls = mockFetch(() => {
    const audio = mp3Response();
    // The first chunk eats the whole budget; the next chunk must not start.
    clock = NARRATION_DEADLINE_MS + 1_000;
    return audio;
  });

  await assert.rejects(
    () => generateAudio(longLecture(), { now: () => clock }),
    (error) => {
      assert.ok(error instanceof TtsGenerationError);
      assert.match(error.message, /took too long/i);
      return true;
    },
  );

  assert.equal(calls.length, 1, "no new chunk is started after the deadline");
});

test("a retry that would cross the deadline fails cleanly instead of waiting", async () => {
  resetTtsEnv();
  process.env.TTS_API_KEY = "test-key";

  const calls = mockFetch(() => rateLimitResponse({ "Retry-After": "30" }));
  const sleeps = [];

  await assert.rejects(
    () =>
      synthesizeSpeech("Hello.", {
        sleep: async (ms) => {
          sleeps.push(ms);
        },
        now: () => 0,
        budgetMs: 5_000,
      }),
    (error) => {
      assert.ok(error instanceof TtsGenerationError);
      assert.match(error.message, /took too long/i);
      return true;
    },
  );

  assert.equal(calls.length, 1);
  assert.equal(sleeps.length, 0, "a wait longer than the budget is never started");
});

test("the teaser surfaces the same classified 429 messages", async () => {
  resetTtsEnv();
  process.env.TTS_API_KEY = "test-key";

  const quotaCalls = mockFetch(() => quotaResponse());
  const { options } = fastSpeechOptions();
  const quotaTeaser = await handleTeaser(
    TRAINING_ID,
    makeDeps({ synthesize: (text) => synthesizeSpeech(text, options) }).deps,
  );
  assert.equal(quotaTeaser.status, 502);
  const quotaBody = await quotaTeaser.json();
  assert.match(quotaBody.error, /no remaining credit/i);
  assert.equal(quotaCalls.length, 1);

  const rateCalls = mockFetch(() => rateLimitResponse());
  const rateTeaser = await handleTeaser(
    TRAINING_ID,
    makeDeps({ synthesize: (text) => synthesizeSpeech(text, options) }).deps,
  );
  assert.equal(rateTeaser.status, 502);
  const rateBody = await rateTeaser.json();
  assert.match(rateBody.error, /rate-limiting requests right now/i);
  assert.equal(rateCalls.length, 3);
});

test("synthesizeSpeech rejects with a TtsGenerationError, not an empty error", async () => {
  resetTtsEnv();
  process.env.TTS_API_KEY = "test-key";
  const calls = mockFetch(() => new Response("", { status: 500 }));
  const { options } = fastSpeechOptions();

  await assert.rejects(
    () => synthesizeSpeech("Hello.", options),
    (error) => error instanceof TtsGenerationError && error.message.length > 0,
  );
  assert.equal(calls.length, 3, "5xx is transient and retried twice");
});

// --- (e) not configured ------------------------------------------------------

test("with no key the teaser endpoint returns 503 { configured: false }", async () => {
  resetTtsEnv();
  const calls = mockFetch(() => mp3Response());
  const { deps } = makeDeps({ configured: () => false });

  const response = await handleTeaser(TRAINING_ID, deps);

  assert.equal(response.status, 503);
  const body = await response.json();
  assert.equal(body.configured, false);
  assert.equal(typeof body.error, "string");
  assert.equal(calls.length, 0);
});

// --- bottom prompt -----------------------------------------------------------

test("bottom prompt renders nothing once the training is narrated", () => {
  assert.equal(
    getBottomPromptContent({ hasAudio: true, hasLecture: true, credits: 0 }),
    null,
  );
  assert.equal(
    getBottomPromptContent({ hasAudio: true, hasLecture: true, credits: 3 }),
    null,
  );
});

test("bottom prompt shows the buy variant only when audio is missing and credits are zero", () => {
  const content = getBottomPromptContent({
    hasAudio: false,
    hasLecture: true,
    credits: 0,
  });

  assert.ok(content);
  assert.equal(content.variant, "buy");
  assert.equal(content.heading, "Hear this on the way there");
  assert.match(content.body, /downloadable/);
  assert.match(content.cta, /^Unlock /);
});

test("bottom prompt shows the narrate action when the user has a credit", () => {
  const content = getBottomPromptContent({
    hasAudio: false,
    hasLecture: true,
    credits: 2,
  });

  assert.ok(content);
  assert.equal(content.variant, "narrate");
  assert.equal(content.cta, "Narrate this lecture — 1 credit (2 left)");
});

test("bottom prompt renders nothing when there is no lecture", () => {
  assert.equal(
    getBottomPromptContent({ hasAudio: false, hasLecture: false, credits: 0 }),
    null,
  );
});

// --- /api/events -------------------------------------------------------------

function eventRequest(body) {
  return new Request("https://example.test/api/events", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

function eventDeps({ user = { id: USER_ID } } = {}) {
  const rows = [];
  return {
    rows,
    deps: {
      getUser: async () => user,
      insert: async (row) => {
        rows.push(row);
      },
    },
  };
}

test("every allowlisted event is accepted with 204 and inserted once", async () => {
  for (const event of ANALYTICS_EVENTS) {
    const { deps, rows } = eventDeps();
    const response = await handleAnalyticsEvent(
      eventRequest({ event, trainingId: TRAINING_ID, metadata: { source: "test" } }),
      deps,
    );
    assert.equal(response.status, 204, event);
    assert.equal(rows.length, 1, event);
    assert.equal(rows[0].event, event);
    assert.equal(rows[0].training_id, TRAINING_ID);
    assert.equal(rows[0].user_id, USER_ID);
  }
});

test("unknown event names are rejected with a JSON error and never inserted", async () => {
  const { deps, rows } = eventDeps();
  const response = await handleAnalyticsEvent(
    eventRequest({ event: "teaser_purchase" }),
    deps,
  );

  assert.equal(response.status, 400);
  const body = await response.json();
  assert.equal(typeof body.error, "string");
  assert.equal(rows.length, 0);
});

test("events require a session and a JSON body", async () => {
  const signedOut = eventDeps({ user: null });
  const unsigned = await handleAnalyticsEvent(
    eventRequest({ event: "teaser_play" }),
    signedOut.deps,
  );
  assert.equal(unsigned.status, 401);

  const { deps } = eventDeps();
  const malformed = await handleAnalyticsEvent(
    new Request("https://example.test/api/events", { method: "POST", body: "{" }),
    deps,
  );
  assert.equal(malformed.status, 400);
});
