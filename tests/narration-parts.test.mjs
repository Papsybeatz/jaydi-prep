import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";

const require = createRequire(import.meta.url);
const dist = process.env.JAYDI_TTS_TEST_DIST || "/tmp/jaydi-test-tts";

const {
  planNarration,
  synthesizeNarrationPart,
  finalizeNarration,
} = require(`${dist}/lib/tts/narrationParts.js`);
const { chunkTextForSpeech } = require(`${dist}/lib/tts/chunkText.js`);

const TRAINING_ID = "11111111-1111-4111-8111-111111111111";
const USER_ID = "22222222-2222-4222-8222-222222222222";

/**
 * A full lecture is ~19k characters, which is five 4k provider requests.
 */
function lecture19k() {
  const sentence =
    "This sentence explains one part of the role clearly and calmly for the candidate preparing today. ";
  return sentence.repeat(Math.ceil(19000 / sentence.length)).slice(0, 19000);
}

const PART_PATH = (index) =>
  `${USER_ID}/${TRAINING_ID}-part-${String(index).padStart(2, "0")}.mp3`;
const FINAL_PATH = `${USER_ID}/${TRAINING_ID}.mp3`;
const PART_PREFIX = `${TRAINING_ID}-part-`;

function makeDeps({
  lecture = lecture19k(),
  configured = true,
  failFinalUpload = false,
  credit = "purchase-1",
  initialAudioPath = "",
  audioGeneratedAt = null,
  lectureEditedAt = null,
} = {}) {
  const objects = new Map();
  const synthCalls = [];
  const consumed = [];
  const removed = [];
  const setAudioPathCalls = [];
  const audioStamps = [];
  let audioPath = initialAudioPath;

  const deps = {
    getUser: async () => ({ id: USER_ID }),
    getTraining: async () => ({
      id: TRAINING_ID,
      lectureText: lecture,
      audioPath,
      audioGeneratedAt,
      lectureEditedAt,
    }),
    isConfigured: () => configured,
    synthesize: async (text) => {
      synthCalls.push(text);
      const call = synthCalls.length - 1;
      return {
        data: Buffer.alloc(40 + call, call + 1),
        contentType: "audio/mpeg",
      };
    },
    listParts: async () => {
      return [...objects.keys()]
        .map((name) => {
          const prefix = `${USER_ID}/${PART_PREFIX}`;
          if (!name.startsWith(prefix) || !name.endsWith(".mp3")) {
            return null;
          }
          const parsed = Number(name.slice(prefix.length, -4));
          return Number.isInteger(parsed) ? parsed : null;
        })
        .filter((value) => value !== null)
        .sort((left, right) => left - right);
    },
    partPath: (_userId, _trainingId, index) => PART_PATH(index),
    finalPath: () => FINAL_PATH,
    upload: async (path, data) => {
      if (failFinalUpload && path === FINAL_PATH) {
        throw new Error("storage went away");
      }
      objects.set(path, Buffer.from(data));
    },
    download: async (path) => {
      if (!objects.has(path)) {
        throw new Error(`missing object ${path}`);
      }
      return objects.get(path);
    },
    createUrl: async (path) =>
      objects.has(path) ? `https://example.test/${path}` : null,
    remove: async (paths) => {
      for (const path of paths) {
        objects.delete(path);
        removed.push(path);
      }
    },
    setAudioPath: async (_trainingId, _userId, next) => {
      audioPath = next;
      setAudioPathCalls.push(next);
    },
    setAudioGeneratedAt: async (_trainingId, _userId, at) => {
      audioStamps.push(at);
    },
    consumeCredit: async () => {
      if (credit instanceof Error) {
        throw credit;
      }
      if (credit === null) {
        return null;
      }
      consumed.push(credit);
      return credit;
    },
  };

  return {
    deps,
    objects,
    synthCalls,
    consumed,
    removed,
    setAudioPathCalls,
    audioStamps,
    getAudioPath: () => audioPath,
  };
}

function partRequest(index) {
  return new Request(
    `https://example.test/api/train/${TRAINING_ID}/narration/part`,
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ index }),
    },
  );
}

function seedPart(objects, index, data) {
  objects.set(PART_PATH(index), Buffer.from(data));
}

// --- plan --------------------------------------------------------------------

test("plan reports totalParts and nextMissing for a 19k-char lecture", async () => {
  const { deps, consumed } = makeDeps();
  const response = await planNarration(TRAINING_ID, deps);

  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.totalParts, 5);
  assert.equal(body.totalParts, chunkTextForSpeech(lecture19k()).length);
  assert.deepEqual(body.readyParts, []);
  assert.equal(body.nextMissing, 0);
  assert.equal(body.alreadyComplete, false);
  assert.equal(body.creditsCharged, 0);
  assert.equal(consumed.length, 0, "plan never charges");
});

test("plan reports the parts that already exist and the next gap", async () => {
  const { deps, objects } = makeDeps();
  seedPart(objects, 0, Buffer.from([1]));
  seedPart(objects, 1, Buffer.from([2]));

  const body = await (await planNarration(TRAINING_ID, deps)).json();
  assert.deepEqual(body.readyParts, [0, 1]);
  assert.equal(body.nextMissing, 2);
  assert.equal(body.alreadyComplete, false);
});

test("plan for an already narrated lecture returns alreadyComplete with a URL and charges nothing", async () => {
  const { deps, objects, consumed } = makeDeps();
  objects.set(FINAL_PATH, Buffer.from("audio"));
  await deps.setAudioPath(TRAINING_ID, USER_ID, FINAL_PATH);

  const body = await (await planNarration(TRAINING_ID, deps)).json();
  assert.equal(body.alreadyComplete, true);
  assert.equal(body.audioUrl, `https://example.test/${FINAL_PATH}`);
  assert.equal(body.creditsCharged, 0);
  assert.equal(consumed.length, 0);
});

// --- parts -------------------------------------------------------------------

test("a part that already exists is not re-synthesised", async () => {
  const { deps, synthCalls, objects } = makeDeps();
  seedPart(objects, 0, Buffer.from([9, 9, 9]));

  const response = await synthesizeNarrationPart(
    TRAINING_ID,
    partRequest(0),
    deps,
  );

  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.stored, true);
  assert.equal(body.cached, true);
  assert.equal(synthCalls.length, 0, "zero provider calls for a cached part");
});

test("resume after parts 0-1 exist requests only part 2 and later", async () => {
  const { deps, synthCalls, objects } = makeDeps();
  seedPart(objects, 0, Buffer.from([1]));
  seedPart(objects, 1, Buffer.from([2]));
  const chunks = chunkTextForSpeech(lecture19k());

  const plan = await (await planNarration(TRAINING_ID, deps)).json();
  for (let index = 0; index < plan.totalParts; index += 1) {
    if (plan.readyParts.includes(index)) {
      continue;
    }
    const response = await synthesizeNarrationPart(
      TRAINING_ID,
      partRequest(index),
      deps,
    );
    assert.equal(response.status, 200);
  }

  assert.equal(synthCalls.length, 3, "parts 0 and 1 are not re-requested");
  assert.deepEqual(synthCalls, chunks.slice(2));
});

test("an out-of-range part index is rejected without calling the provider", async () => {
  const { deps, synthCalls } = makeDeps();
  const response = await synthesizeNarrationPart(
    TRAINING_ID,
    partRequest(5),
    deps,
  );

  assert.equal(response.status, 400);
  const body = await response.json();
  assert.match(body.error, /does not exist/);
  assert.equal(body.totalParts, 5);
  assert.equal(synthCalls.length, 0);
});

test("part synthesis keeps the per-request budget under the route maxDuration", async () => {
  const { deps } = makeDeps();
  let budgetMs;
  deps.synthesize = async (text, options) => {
    budgetMs = options?.budgetMs;
    return { data: Buffer.from([1]), contentType: "audio/mpeg" };
  };

  const response = await synthesizeNarrationPart(
    TRAINING_ID,
    partRequest(0),
    deps,
  );

  assert.equal(response.status, 200);
  assert.equal(budgetMs, 45000);
});

test("a non-MP3 provider response is rejected so parts cannot be joined into garbage", async () => {
  const { deps, objects } = makeDeps();
  deps.synthesize = async () => ({
    data: Buffer.from([1]),
    contentType: "audio/wav",
  });

  const response = await synthesizeNarrationPart(
    TRAINING_ID,
    partRequest(0),
    deps,
  );

  assert.equal(response.status, 502);
  assert.match((await response.json()).error, /instead of MP3/);
  assert.equal(objects.size, 0);
});

// --- finalize ----------------------------------------------------------------

test("finalize refuses with 409 and charges nothing when a part is missing", async () => {
  const { deps, objects, consumed, getAudioPath } = makeDeps();
  seedPart(objects, 0, Buffer.from([1]));
  seedPart(objects, 1, Buffer.from([2]));

  const response = await finalizeNarration(TRAINING_ID, deps);

  assert.equal(response.status, 409);
  const body = await response.json();
  assert.deepEqual(body.missing, [2, 3, 4]);
  assert.match(body.error, /Nothing was charged/);
  assert.equal(consumed.length, 0);
  assert.equal(objects.has(FINAL_PATH), false);
  assert.equal(getAudioPath(), "");
});

test("finalize assembles parts in index order and charges exactly once", async () => {
  const { deps, objects, consumed, removed, getAudioPath } = makeDeps();

  // Insert deliberately out of order; the join must still follow the index.
  const payloads = [
    Buffer.from([0xa0, 0xa1, 0xa2]),
    Buffer.from([0xb0, 0xb1]),
    Buffer.from([0xc0]),
    Buffer.from([0xd0, 0xd1, 0xd2, 0xd3]),
    Buffer.from([0xe0, 0xe1]),
  ];
  for (const index of [3, 0, 4, 1, 2]) {
    seedPart(objects, index, payloads[index]);
  }

  const response = await finalizeNarration(TRAINING_ID, deps);

  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.creditsCharged, 1);
  assert.equal(body.audioUrl, `https://example.test/${FINAL_PATH}`);
  assert.deepEqual(consumed, ["purchase-1"], "exactly one credit");

  const expected = Buffer.concat(payloads);
  assert.ok(objects.get(FINAL_PATH).equals(expected), "joined in index order");
  assert.equal(getAudioPath(), FINAL_PATH);
  assert.deepEqual(
    removed.sort(),
    [0, 1, 2, 3, 4].map(PART_PATH).sort(),
    "parts are deleted after a successful finalise",
  );
  assert.equal(objects.has(PART_PATH(0)), false);
});

test("finalize charges nothing when the upload fails, cleans up, and keeps the parts", async () => {
  const { deps, objects, consumed, getAudioPath } = makeDeps({
    failFinalUpload: true,
  });
  for (let index = 0; index < 5; index += 1) {
    seedPart(objects, index, Buffer.from([index]));
  }

  const response = await finalizeNarration(TRAINING_ID, deps);

  assert.equal(response.status, 500);
  assert.equal(consumed.length, 0, "no charge when nothing was stored");
  assert.equal(objects.has(FINAL_PATH), false);
  assert.equal(getAudioPath(), "", "audioPath was never committed");
  for (let index = 0; index < 5; index += 1) {
    assert.ok(objects.has(PART_PATH(index)), `part ${index} is kept for retry`);
  }
});

test("finalize rolls back the audio and charges nothing when the user has no credit", async () => {
  const { deps, objects, consumed, getAudioPath } = makeDeps({ credit: null });
  for (let index = 0; index < 5; index += 1) {
    seedPart(objects, index, Buffer.from([index]));
  }

  const response = await finalizeNarration(TRAINING_ID, deps);

  assert.equal(response.status, 402);
  const body = await response.json();
  assert.equal(body.needsPass, true);
  assert.equal(consumed.length, 0);
  assert.equal(objects.has(FINAL_PATH), false, "stored audio is rolled back");
  assert.equal(getAudioPath(), "", "audioPath is rolled back");
  assert.equal(objects.has(PART_PATH(0)), true, "parts are kept");
});

test("finalize rolls back when the credit check throws", async () => {
  const { deps, objects, getAudioPath } = makeDeps({
    credit: new Error("rpc unavailable"),
  });
  for (let index = 0; index < 5; index += 1) {
    seedPart(objects, index, Buffer.from([index]));
  }

  const response = await finalizeNarration(TRAINING_ID, deps);

  assert.equal(response.status, 500);
  assert.equal(objects.has(FINAL_PATH), false);
  assert.equal(getAudioPath(), "");
  assert.equal(objects.has(PART_PATH(0)), true);
});

// --- end to end --------------------------------------------------------------

test("a 19k-char lecture through plan → parts → finalize produces one MP3 equal to the sum of the parts", async () => {
  const { deps, objects, synthCalls, consumed } = makeDeps();
  const chunks = chunkTextForSpeech(lecture19k());

  const plan = await (await planNarration(TRAINING_ID, deps)).json();
  assert.equal(plan.totalParts, 5);

  const partBuffers = [];
  for (let index = 0; index < plan.totalParts; index += 1) {
    const before = synthCalls.length;
    const response = await synthesizeNarrationPart(
      TRAINING_ID,
      partRequest(index),
      deps,
    );
    assert.equal(response.status, 200);
    assert.equal(synthCalls.length, before + 1, `part ${index} made one request`);
    assert.equal(synthCalls[before], chunks[index], "each part is its own chunk");
    partBuffers.push(objects.get(PART_PATH(index)));
  }

  const response = await finalizeNarration(TRAINING_ID, deps);
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.creditsCharged, 1);
  assert.deepEqual(consumed, ["purchase-1"]);

  const final = objects.get(FINAL_PATH);
  const expected = Buffer.concat(partBuffers);
  assert.equal(final.length, partBuffers.reduce((sum, part) => sum + part.length, 0));
  assert.ok(final.equals(expected), "the final MP3 is the exact concatenation");
  assert.equal(objects.size, 1, "only the final object remains");
});

// --- audio staleness ---------------------------------------------------------

test("finalize stamps audioGeneratedAt on the row after a successful narration", async () => {
  const { deps, audioStamps } = makeDeps();

  const planResponse = await planNarration(TRAINING_ID, deps);
  const total = (await planResponse.json()).totalParts;
  for (let index = 0; index < total; index += 1) {
    await synthesizeNarrationPart(
      TRAINING_ID,
      new Request("http://localhost/narration/part", {
        method: "POST",
        body: JSON.stringify({ index }),
      }),
      deps,
    );
  }

  const response = await finalizeNarration(TRAINING_ID, deps);
  assert.equal(response.status, 200);
  assert.equal(audioStamps.length, 1, "the timestamp is written exactly once");
  assert.ok(!Number.isNaN(Date.parse(audioStamps[0])));
});

test("stale audio is re-narrated for one credit instead of returned as complete", async () => {
  const { deps, consumed, synthCalls, getAudioPath } = makeDeps({
    initialAudioPath: FINAL_PATH,
    audioGeneratedAt: "2026-12-14T10:00:00.000Z",
    lectureEditedAt: "2026-12-15T10:00:00.000Z",
  });

  const planResponse = await planNarration(TRAINING_ID, deps);
  const plan = await planResponse.json();
  assert.equal(plan.alreadyComplete, false);
  assert.deepEqual(plan.readyParts, []);
  assert.equal(plan.nextMissing, 0);

  for (let index = 0; index < plan.totalParts; index += 1) {
    const response = await synthesizeNarrationPart(
      TRAINING_ID,
      new Request("http://localhost/narration/part", {
        method: "POST",
        body: JSON.stringify({ index }),
      }),
      deps,
    );
    assert.equal((await response.json()).cached, false);
  }

  const before = synthCalls.length;
  assert.equal(before, plan.totalParts, "every part is synthesised from the new text");

  const finalized = await finalizeNarration(TRAINING_ID, deps);
  assert.equal(finalized.status, 200);
  assert.equal(consumed.length, 1, "exactly one credit for the update");
  assert.equal(getAudioPath(), FINAL_PATH);
});
