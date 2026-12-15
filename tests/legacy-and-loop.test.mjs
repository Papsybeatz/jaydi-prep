import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";

const require = createRequire(import.meta.url);
const dist = process.env.JAYDI_TEST_DIST || "/tmp/jaydi-test";
const { isLegacyTruncatedLecture } = require(`${dist}/legacyLecture.js`);
const { LECTURE_SECTIONS } = require(`${dist}/lectureSections.js`);
const { requestSection, runSectionLoop } = require(`${dist}/sectionLoop.js`);

// --- Legacy detection predicate -------------------------------------------

test("legacy: sections null + non-empty text => actionable", () => {
  assert.equal(
    isLegacyTruncatedLecture({ sections: null, lectureText: "Old lecture text" }),
    true,
  );
});

test("legacy: sections populated => not actionable", () => {
  assert.equal(
    isLegacyTruncatedLecture({
      sections: { "understanding-the-role": "body" },
      lectureText: "assembled text",
    }),
    false,
  );
});

test("legacy: sections null + empty text => not actionable (continue-generating owns it)", () => {
  assert.equal(isLegacyTruncatedLecture({ sections: null, lectureText: "  " }), false);
});

test("legacy: sections {} + non-empty text => actionable", () => {
  assert.equal(
    isLegacyTruncatedLecture({ sections: {}, lectureText: "Old lecture text" }),
    true,
  );
});

test("legacy: an edited lecture is complete, never actionable", () => {
  assert.equal(
    isLegacyTruncatedLecture({
      sections: {},
      lectureText: "Text the owner wrote by hand",
      lectureEditedAt: "2026-12-15T09:00:00.000Z",
    }),
    false,
  );
});

test("legacy: edited timestamp wins even if the text is empty", () => {
  assert.equal(
    isLegacyTruncatedLecture({
      sections: {},
      lectureText: "",
      lectureEditedAt: "2026-12-15T09:00:00.000Z",
    }),
    false,
  );
});

// --- Section loop reuse ----------------------------------------------------

const TRAINING_ID = "11111111-1111-4111-8111-111111111111";

function makeServer({ failAt = -1 } = {}) {
  const calls = [];
  const saved = [];

  const fetchImpl = async (url, init) => {
    const callIndex = calls.length;
    const body = JSON.parse(init.body);
    calls.push({ url, method: init.method, sectionId: body.sectionId });

    if (callIndex === failAt) {
      return new Response(JSON.stringify({ error: "provider exploded" }), {
        status: 502,
        headers: { "Content-Type": "application/json" },
      });
    }

    saved.push(body.sectionId);
    return new Response(JSON.stringify({ sectionId: body.sectionId }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  };

  return { calls, saved, fetchImpl };
}

test("regenerate issues one ordered section call per section for the training id", async () => {
  const server = makeServer();
  const outcome = await runSectionLoop({
    generateSection: (section) =>
      requestSection({
        trainingId: TRAINING_ID,
        section,
        fetchImpl: server.fetchImpl,
      }),
  });

  assert.equal(outcome.ok, true);
  assert.equal(server.calls.length, LECTURE_SECTIONS.length);
  assert.deepEqual(
    server.calls.map((call) => call.sectionId),
    LECTURE_SECTIONS.map((section) => section.id),
  );
  assert.ok(
    server.calls.every(
      (call) =>
        call.url === `/api/train/${TRAINING_ID}/section` && call.method === "POST",
    ),
  );
});

test("mid-loop failure stops at the failing index and preserves earlier sections", async () => {
  const server = makeServer({ failAt: 3 });
  const outcome = await runSectionLoop({
    generateSection: (section) =>
      requestSection({
        trainingId: TRAINING_ID,
        section,
        fetchImpl: server.fetchImpl,
      }),
  });

  assert.equal(outcome.ok, false);
  assert.equal(outcome.index, 3);
  assert.equal(outcome.section.id, LECTURE_SECTIONS[3].id);
  assert.equal(server.calls.length, 4, "stops immediately after the failure");
  assert.deepEqual(
    server.saved,
    LECTURE_SECTIONS.slice(0, 3).map((section) => section.id),
    "only the sections written before the failure are saved",
  );
});

test("retry resumes at the failed index without re-running completed sections", async () => {
  const first = makeServer({ failAt: 3 });
  const firstOutcome = await runSectionLoop({
    generateSection: (section) =>
      requestSection({
        trainingId: TRAINING_ID,
        section,
        fetchImpl: first.fetchImpl,
      }),
  });
  assert.equal(firstOutcome.ok, false);
  const savedBeforeRetry = [...first.saved];

  // Same "server" data, but the retry run starts at the failed index.
  const retry = makeServer();
  const retryOutcome = await runSectionLoop({
    startIndex: firstOutcome.index,
    generateSection: (section) =>
      requestSection({
        trainingId: TRAINING_ID,
        section,
        fetchImpl: retry.fetchImpl,
      }),
  });

  assert.equal(retryOutcome.ok, true);
  assert.deepEqual(
    retry.calls.map((call) => call.sectionId),
    LECTURE_SECTIONS.slice(3).map((section) => section.id),
    "retry only requests the failed and remaining sections",
  );
  assert.equal(retry.calls.length, LECTURE_SECTIONS.length - 3);
  for (const call of retry.calls) {
    assert.ok(
      !savedBeforeRetry.includes(call.sectionId),
      `${call.sectionId} must not be re-run`,
    );
  }
  assert.deepEqual(
    [...savedBeforeRetry, ...retry.saved],
    LECTURE_SECTIONS.map((section) => section.id),
    "the combined run saves each section exactly once, in order",
  );
});
