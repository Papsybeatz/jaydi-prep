import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";

const require = createRequire(import.meta.url);
const aiDist = process.env.JAYDI_TEST_DIST || "/tmp/jaydi-test";
const dist = process.env.JAYDI_TTS_TEST_DIST || "/tmp/jaydi-test-tts";

const {
  LECTURE_SECTIONS,
  LECTURE_SECTION_COUNT,
  assembleLecture,
} = require(`${aiDist}/lectureSections.js`);
const { formatSectionProgress } = require(`${aiDist}/sectionLoop.js`);
const { isNarrationStale } = require(`${dist}/lib/trainings/audioStaleness.js`);
const { patchLecture, MAX_LECTURE_CHARS } = require(
  `${dist}/lib/trainings/lectureEdit.js`,
);

const TRAINING_ID = "11111111-1111-4111-8111-111111111111";
const USER_ID = "22222222-2222-4222-8222-222222222222";
const realFetch = globalThis.fetch;

test.afterEach(() => {
  globalThis.fetch = realFetch;
});

// --- Structure --------------------------------------------------------------

test("the lecture has 8 sections with unique ids", () => {
  assert.equal(LECTURE_SECTION_COUNT, 8);
  assert.equal(LECTURE_SECTIONS.length, 8);
  const ids = LECTURE_SECTIONS.map((section) => section.id);
  assert.equal(new Set(ids).size, ids.length, "section ids must be unique");
});

test("'How to execute the role' is the final section", () => {
  const last = LECTURE_SECTIONS[LECTURE_SECTIONS.length - 1];
  assert.equal(last.id, "execute-the-role");
  assert.equal(last.title, "How to execute the role");
  assert.equal(last.heading, "8. HOW TO EXECUTE THE ROLE");
  assert.equal(
    LECTURE_SECTIONS.filter((section) => section.id === "execute-the-role").length,
    1,
  );
});

test("the execution instruction is profession-agnostic and ordered", () => {
  const section = LECTURE_SECTIONS.find((entry) => entry.id === "execute-the-role");
  const instruction = section.instruction;
  assert.match(instruction, /30 \/ 60 \/ 90 days/);
  assert.match(instruction, /profession/);
  assert.match(instruction, /build versus buy/);
  assert.match(instruction, /60-second/);
  assert.match(section.targetWords, /^400-550$/);

  const anchors = [
    "30 / 60 / 90",
    "first,",
    "workstreams",
    "trade-offs",
    "measure success",
    "risks",
    "60-second",
  ];
  let cursor = -1;
  for (const anchor of anchors) {
    const at = instruction.indexOf(anchor, cursor + 1);
    assert.ok(at > cursor, `"${anchor}" must appear in order`);
    cursor = at;
  }
});

test("the execution instruction sets the benchmark quality bar", () => {
  const section = LECTURE_SECTIONS.find((entry) => entry.id === "execute-the-role");
  const instruction = section.instruction;

  // Profession-agnostic wording across non-software roles.
  for (const role of [
    "backend engineer",
    "nurse",
    "teacher",
    "marketing manager",
    "finance analyst",
  ]) {
    assert.ok(instruction.includes(role), `instruction must mention ${role}`);
  }
  assert.match(instruction, /never assume software/);

  // Sequenced plan shipping a first owned deliverable.
  assert.match(instruction, /shipping a first owned deliverable/);

  // First move is named concretely with real components and unlocks downstream.
  assert.match(instruction, /actual system, process or artefact/);
  assert.match(instruction, /real components/);
  assert.match(instruction, /never a category/);
  assert.match(instruction, /unlocks everything downstream/);

  // Trade-offs demand a chosen side, never a neutral listing.
  assert.match(instruction, /at least three trade-offs/);
  assert.match(instruction, /real choice with the side the candidate would take and why/);
  assert.match(instruction, /never a neutral 'whether X or Y'/);
  assert.match(instruction, /never hedge a trade-off/);

  // Measures and risks paired with mitigations.
  assert.match(instruction, /measures a hiring manager in this role would actually use/);
  assert.match(instruction, /two or three risks/);
  assert.match(instruction, /each paired with the mitigation/);

  // 60-second close commits to the first move rather than planning to learn.
  assert.match(instruction, /opening with the first move/);
  assert.match(instruction, /closing with a commitment/);
  assert.match(instruction, /decisive claim about what they would build first/);
  assert.match(instruction, /outcome it makes possible/);
  assert.match(instruction, /not a plan to decide or to learn first/);
  assert.match(instruction, /never end on 'I would spend time learning'/);

  // Resume evidence and an explicit quality bar.
  assert.match(instruction, /Quality bar:/);
  assert.match(instruction, /specific and opinionated/);
  assert.match(instruction, /named systems, components and measures/);
  assert.match(instruction, /use them as evidence rather than restating them as intentions/);
});

test("progress copy counts to 8", () => {
  assert.equal(formatSectionProgress(0), "Writing section 1 of 8");
  assert.equal(formatSectionProgress(7, "How to execute the role"),
    "Writing section 8 of 8 — How to execute the role");
});

test("assembly appends a missing 8th section in order without touching the rest", () => {
  const seven = Object.fromEntries(
    LECTURE_SECTIONS.slice(0, 7).map((section) => [section.id, `body of ${section.id}`]),
  );
  const before = assembleLecture(seven);
  assert.ok(before.includes("7. EMBODIMENT EXERCISES"));
  assert.ok(!before.includes("8. HOW TO EXECUTE THE ROLE"));

  const after = assembleLecture({
    ...seven,
    "execute-the-role": "body of execute-the-role",
  });
  assert.ok(after.startsWith(before.trimEnd()), "existing text is preserved");
  assert.ok(
    after.indexOf("8. HOW TO EXECUTE THE ROLE") >
      after.indexOf("7. EMBODIMENT EXERCISES"),
  );
  for (const section of LECTURE_SECTIONS.slice(0, 7)) {
    assert.ok(after.includes(`body of ${section.id}`));
  }
});

// --- Audio staleness truth table -------------------------------------------

const AUDIO = "user/training.mp3";
const EARLIER = "2026-12-14T10:00:00.000Z";
const LATER = "2026-12-15T10:00:00.000Z";

test("staleness: no audio is never stale", () => {
  assert.equal(
    isNarrationStale({ audioPath: "", audioGeneratedAt: null, lectureEditedAt: LATER }),
    false,
  );
  assert.equal(
    isNarrationStale({ audioPath: null, lectureEditedAt: LATER }),
    false,
  );
});

test("staleness: audio newer than the edit is current", () => {
  assert.equal(
    isNarrationStale({
      audioPath: AUDIO,
      audioGeneratedAt: LATER,
      lectureEditedAt: EARLIER,
    }),
    false,
  );
});

test("staleness: audio older than the edit is stale", () => {
  assert.equal(
    isNarrationStale({
      audioPath: AUDIO,
      audioGeneratedAt: EARLIER,
      lectureEditedAt: LATER,
    }),
    true,
  );
});

test("staleness: audio with a null timestamp is stale once edited", () => {
  assert.equal(
    isNarrationStale({
      audioPath: AUDIO,
      audioGeneratedAt: null,
      lectureEditedAt: LATER,
    }),
    true,
  );
  assert.equal(
    isNarrationStale({ audioPath: AUDIO, lectureEditedAt: LATER }),
    true,
  );
});

test("staleness: never edited means never stale", () => {
  assert.equal(
    isNarrationStale({ audioPath: AUDIO, audioGeneratedAt: EARLIER, lectureEditedAt: null }),
    false,
  );
});

// --- PATCH validation and the no-API-call guarantee ------------------------

function makeDeps({ saveError = null } = {}) {
  const saves = [];
  return {
    saves,
    deps: {
      getUser: async () => ({ id: USER_ID }),
      loadTraining: async (id, userId) =>
        id === TRAINING_ID && userId === USER_ID ? { id: TRAINING_ID } : null,
      saveLecture: async (id, userId, lectureText) => {
        if (saveError) throw saveError;
        saves.push({ id, userId, lectureText });
        return LATER;
      },
    },
  };
}

function patchRequest(body) {
  return new Request(`http://localhost/api/train/${TRAINING_ID}/lecture`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

test("PATCH saves trimmed text and returns lectureEditedAt", async () => {
  const { deps, saves } = makeDeps();
  const response = await patchLecture(
    TRAINING_ID,
    patchRequest({ lectureText: "  My hand-written lecture.  " }),
    deps,
  );
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { ok: true, lectureEditedAt: LATER });
  assert.deepEqual(saves, [
    { id: TRAINING_ID, userId: USER_ID, lectureText: "My hand-written lecture." },
  ]);
});

test("PATCH rejects empty text with 400", async () => {
  const { deps, saves } = makeDeps();
  for (const lectureText of ["", "   ", "\n\n"]) {
    const response = await patchLecture(TRAINING_ID, patchRequest({ lectureText }), deps);
    assert.equal(response.status, 400);
    assert.match((await response.json()).error, /cannot be empty/i);
  }
  assert.equal(saves.length, 0);
});

test("PATCH rejects oversized text with 400", async () => {
  const { deps, saves } = makeDeps();
  const response = await patchLecture(
    TRAINING_ID,
    patchRequest({ lectureText: "x".repeat(MAX_LECTURE_CHARS + 1) }),
    deps,
  );
  assert.equal(response.status, 400);
  assert.match((await response.json()).error, /too long/i);
  assert.equal(saves.length, 0);
});

test("PATCH accepts exactly the maximum length", async () => {
  const { deps } = makeDeps();
  const response = await patchLecture(
    TRAINING_ID,
    patchRequest({ lectureText: "x".repeat(MAX_LECTURE_CHARS) }),
    deps,
  );
  assert.equal(response.status, 200);
});

test("PATCH returns 401, 404 and 500 as JSON", async () => {
  const unauthenticated = {
    ...makeDeps().deps,
    getUser: async () => null,
  };
  const unauthorized = await patchLecture(
    TRAINING_ID,
    patchRequest({ lectureText: "text" }),
    unauthenticated,
  );
  assert.equal(unauthorized.status, 401);
  assert.ok((await unauthorized.json()).error);

  const { deps } = makeDeps();
  const missing = await patchLecture(
    "33333333-3333-4333-8333-333333333333",
    patchRequest({ lectureText: "text" }),
    deps,
  );
  assert.equal(missing.status, 404);

  const broken = makeDeps({ saveError: new Error("db down") });
  const failed = await patchLecture(
    TRAINING_ID,
    patchRequest({ lectureText: "text" }),
    broken.deps,
  );
  assert.equal(failed.status, 500);
  assert.ok((await failed.json()).error);
});

test("PATCH makes no network or model call", async () => {
  let fetchCalls = 0;
  globalThis.fetch = async () => {
    fetchCalls += 1;
    throw new Error("the lecture edit must never reach the network");
  };

  const { deps, saves } = makeDeps();
  const response = await patchLecture(
    TRAINING_ID,
    patchRequest({ lectureText: "Edited with no API call." }),
    deps,
  );

  assert.equal(response.status, 200);
  assert.equal(saves.length, 1);
  assert.equal(fetchCalls, 0, "saving a lecture must not call fetch at all");
});
