import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";

const require = createRequire(import.meta.url);
const dist = process.env.JAYDI_TTS_TEST_DIST || "/tmp/jaydi-test-tts";

const { resumeKey, distinctResumes, resumePreview } = require(
  `${dist}/lib/resumes.js`,
);

const RESUME = `Priya Raman — Product Manager
Led the payments squad at Evio, shipping checkout to 4 markets.
Grew activation 18% in two quarters.`;

const OTHER = `Sam Okafor — Data Engineer
Built dbt models and the analytics platform at Intellias.
Owned ingestion for 30 sources.`;

const JOB_A = `Product Manager
Evio is hiring a product manager for a payments squad.`;

const JOB_B = `Head of Product
Intellias is hiring a head of product.`;

function training(id, resume, jobDescription, createdAt) {
  return { id, resume, jobDescription, createdAt };
}

test("whitespace, case and markdown variants of one resume share one key", () => {
  const variants = [
    RESUME,
    RESUME.toUpperCase(),
    RESUME.replace(/\n/g, "\r\n"),
    `   ${RESUME.replace(/ /g, "   ")}   `,
    `${RESUME}.`,
    RESUME.replace(/\n/g, " \n "),
    RESUME.replace(/ /g, "\u00a0"),
    `\ufeff${RESUME.replace(/\n/g, "\n\n")}`,
    RESUME.replace(/\n/g, "\n• "),
  ];
  const keys = new Set(variants.map((variant) => resumeKey(variant)));
  assert.equal(keys.size, 1, `got ${[...keys].join(", ")}`);
});

test("resumeKey is stable, URL-safe and usable for an empty string", () => {
  for (const text of [RESUME, "", "  ", "a", "🚀🔥", "C++ & C#"]) {
    const key = resumeKey(text);
    assert.match(key, /^[0-9a-z]{12}$/, `bad key for ${JSON.stringify(text)}`);
    assert.equal(resumeKey(text), key);
  }
  assert.equal(resumeKey(""), resumeKey("   \n\t "));
  assert.notEqual(resumeKey(""), resumeKey(RESUME));
});

test("two different resumes form two entries, newest use first", () => {
  const groups = distinctResumes([
    training("t1", RESUME, JOB_A, "2026-11-02T10:00:00.000Z"),
    training("t2", OTHER, JOB_B, "2026-12-10T09:00:00.000Z"),
    training("t3", ` ${RESUME.toUpperCase()} `, JOB_A, "2026-12-05T10:00:00.000Z"),
  ]);

  assert.equal(groups.length, 2);
  assert.equal(groups[0].key, resumeKey(OTHER));
  assert.equal(groups[0].trainingCount, 1);
  assert.equal(groups[1].key, resumeKey(RESUME));
  assert.equal(groups[1].trainingCount, 2);
  assert.equal(groups[1].text, " " + RESUME.toUpperCase() + " ");
  assert.equal(groups[1].firstUsedAt, "2026-11-02T10:00:00.000Z");
  assert.equal(groups[1].lastUsedAt, "2026-12-05T10:00:00.000Z");
});

test("counts: trainings reuse one resume, roleCount counts distinct roles", () => {
  const groups = distinctResumes([
    training("a", RESUME, JOB_A, "2026-11-01T10:00:00.000Z"),
    training("b", RESUME, `  ${JOB_A.toUpperCase()}  `, "2026-11-10T10:00:00.000Z"),
    training("c", RESUME, JOB_B, "2026-11-20T10:00:00.000Z"),
    training("d", OTHER, JOB_B, "2026-11-21T10:00:00.000Z"),
  ]);

  const resume1 = groups.find((group) => group.key === resumeKey(RESUME));
  const resume2 = groups.find((group) => group.key === resumeKey(OTHER));
  assert.equal(resume1.trainingCount, 3);
  assert.equal(resume1.roleCount, 2);
  assert.equal(resume2.trainingCount, 1);
  assert.equal(resume2.roleCount, 1);
});

test("empty resumes are skipped", () => {
  assert.deepEqual(
    distinctResumes([
      training("a", "", JOB_A, "2026-11-01T10:00:00.000Z"),
      training("b", "   \n\t ", JOB_B, "2026-11-02T10:00:00.000Z"),
    ]),
    [],
  );
  const groups = distinctResumes([
    training("a", "", JOB_A, "2026-11-01T10:00:00.000Z"),
    training("b", RESUME, JOB_A, "2026-11-02T10:00:00.000Z"),
  ]);
  assert.equal(groups.length, 1);
  assert.equal(groups[0].key, resumeKey(RESUME));
});

test("preview collapses whitespace, respects the cap and never cuts mid-word", () => {
  const text = `Line one\n\n  with   gaps\tand more words here to trim.`;
  const preview = resumePreview(text, 30);
  assert.equal(preview, "Line one with gaps and more…");
  assert.ok(preview.length <= 30);
  assert.ok(preview.endsWith("…"));
  // Each side of the cut is a whole word from the input.
  const kept = preview.slice(0, -1);
  assert.ok(kept.split(" ").every((word) => text.replace(/\s+/g, " ").includes(word)));
  assert.ok(!text.replace(/\s+/g, " ").slice(kept.length, kept.length + 1).match(/\S/));
});

test("preview leaves short text untouched and handles a very small cap", () => {
  assert.equal(resumePreview("  Short\nresume  ", 180), "Short resume");
  assert.equal(resumePreview("", 20), "");
  const tiny = resumePreview("alpha beta gamma", 6);
  assert.ok(tiny.length <= 6);
  assert.ok(tiny.endsWith("…"));
});
