import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";

const require = createRequire(import.meta.url);
const dist = process.env.JAYDI_TTS_TEST_DIST || "/tmp/jaydi-test-tts";

const { synthesizeSpeech, isTtsConfigured, TtsGenerationError } = require(
  `${dist}/lib/tts/generateAudio.js`,
);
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

for (const status of [401, 429]) {
  test(`provider ${status} surfaces a readable JSON error, never an empty body`, async () => {
    resetTtsEnv();
    process.env.TTS_API_KEY = "test-key";
    mockFetch(
      () =>
        new Response("provider detail", {
          status,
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
    if (status === 401) {
      assert.match(body.error, /401|API key/);
    } else {
      assert.match(body.error, /429|rate/i);
    }
  });
}

test("synthesizeSpeech rejects with a TtsGenerationError, not an empty error", async () => {
  resetTtsEnv();
  process.env.TTS_API_KEY = "test-key";
  mockFetch(() => new Response("", { status: 500 }));

  await assert.rejects(
    () => synthesizeSpeech("Hello."),
    (error) => error instanceof TtsGenerationError && error.message.length > 0,
  );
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
