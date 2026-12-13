import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";

const require = createRequire(import.meta.url);
const dist = process.env.JAYDI_TTS_TEST_DIST || "/tmp/jaydi-test-tts";

const { buildTrainingAudioFilename, encodeFilenameForHeader } = require(
  `${dist}/lib/downloads/audioFilename.js`,
);

const CREATED = "2026-12-13T09:20:00.000Z";
const ILLEGAL = /[<>:"/\\|?*]/;

test("names the file after the role and the creation date", () => {
  const jobDescription = `Data Engineer
Evio is hiring a data engineer to build the analytics platform.`;
  assert.equal(
    buildTrainingAudioFilename(jobDescription, CREATED),
    "jaydi-data-engineer-2026-12-13.mp3",
  );
});

test("an explicit label wins, like the training page", () => {
  const jobDescription = `About Evio
Job title: Senior Data Engineer
We build things.`;
  assert.equal(
    buildTrainingAudioFilename(jobDescription, CREATED),
    "jaydi-senior-data-engineer-2026-12-13.mp3",
  );
});

test("punctuation, slashes and emoji never leak into the name", () => {
  const filename = buildTrainingAudioFilename(
    "Frontend/Backend Developer — C++ & C# (remote) 🚀🔥",
    CREATED,
  );
  assert.equal(filename, "jaydi-frontend-backend-developer-c-c-remote-2026-12-13.mp3");
  assert.doesNotMatch(filename, ILLEGAL);
  assert.equal(encodeFilenameForHeader(filename), filename);
});

test("a very long title is capped on a word boundary without a trailing hyphen", () => {
  const longTitle = `${"Senior Principal Staff Software Engineer ".repeat(4)}Platform`;
  const filename = buildTrainingAudioFilename(longTitle, CREATED);
  const slug = filename.slice("jaydi-".length, -"-2026-12-13.mp3".length);
  assert.ok(slug.length <= 60, `slug was ${slug.length} chars: ${slug}`);
  assert.ok(!slug.endsWith("-"), slug);
  assert.ok(!slug.includes("--"), slug);
  // The last kept word is whole, not a fragment of the next one.
  assert.ok(longTitle.toLowerCase().startsWith(slug.replace(/-/g, " ")), slug);
  assert.match(filename, /^jaydi-[a-z0-9]+(?:-[a-z0-9]+)*-2026-12-13\.mp3$/);
});

test("an empty or unusable title falls back to the generic name", () => {
  assert.equal(
    buildTrainingAudioFilename("", CREATED),
    "jaydi-interview-training-2026-12-13.mp3",
  );
  assert.equal(
    buildTrainingAudioFilename("   \n\t  ", CREATED),
    "jaydi-interview-training-2026-12-13.mp3",
  );
  assert.equal(
    buildTrainingAudioFilename("🚀🔥 ???", CREATED),
    "jaydi-interview-training-2026-12-13.mp3",
  );
});

test("a missing or invalid date still produces a dated, legal filename", () => {
  for (const createdAt of [null, undefined, "", "not-a-date"]) {
    const filename = buildTrainingAudioFilename("Data Engineer", createdAt);
    assert.match(filename, /^jaydi-data-engineer-\d{4}-\d{2}-\d{2}\.mp3$/);
    assert.doesNotMatch(filename, ILLEGAL);
  }
});

test("accents fold to ASCII", () => {
  assert.equal(
    buildTrainingAudioFilename("Ingénieur Données", CREATED),
    "jaydi-ingenieur-donnees-2026-12-13.mp3",
  );
});
