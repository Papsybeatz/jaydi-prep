import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";

const require = createRequire(import.meta.url);
const dist = process.env.JAYDI_TTS_TEST_DIST || "/tmp/jaydi-test-tts";

const { roleKey, groupTrainingsByRole, normaliseJobDescription } = require(
  `${dist}/lib/roles.js`,
);

const EVIO = `Data Engineer
Evio is hiring a data engineer to build the analytics platform.
You will own our dbt models and partner with product.`;

function training(id, jobDescription, createdAt, audioPath = "") {
  return { id, jobDescription, createdAt, audioPath };
}

test("whitespace, case and trailing punctuation of the same JD share one key", () => {
  const variants = [
    EVIO,
    EVIO.toUpperCase(),
    EVIO.replace(/\n/g, "\r\n"),
    `   ${EVIO.replace(/ /g, "   ")}   `,
    `${EVIO}.`,
    `  ${EVIO.replace(/\n/g, " \n ")} !!!  `,
    EVIO.replace(/ /g, "\u00a0"),
    `\ufeff${EVIO.replace(/\n/g, "\n\n")}`,
  ];
  const keys = new Set(variants.map((variant) => roleKey(variant)));
  assert.equal(keys.size, 1, `got ${[...keys].join(", ")}`);
});

test("two different job descriptions produce different keys", () => {
  const evio = roleKey(EVIO);
  const intellias = roleKey(`Product Manager
Intellias is hiring a product manager for a payments squad.`);
  assert.notEqual(evio, intellias);
});

test("keys are short, URL-safe and stable across calls", () => {
  for (const jd of [EVIO, "", "  ", "a", "🚀🔥", "VP of Eng (Remote) — C++ & C#"]) {
    const key = roleKey(jd);
    assert.match(key, /^[0-9a-z]{12}$/, `bad key for ${JSON.stringify(jd)}: ${key}`);
    assert.equal(roleKey(jd), key);
  }
});

test("empty and short job descriptions still yield a usable key", () => {
  assert.match(roleKey(""), /^[0-9a-z]{12}$/);
  assert.match(roleKey("Engineer"), /^[0-9a-z]{12}$/);
  assert.notEqual(roleKey(""), roleKey("Engineer"));
});

test("normalisation lowercases, collapses whitespace and drops punctuation", () => {
  assert.equal(
    normaliseJobDescription("  Senior  Data\nEngineer!  "),
    "senior data engineer",
  );
});

test("one role with several trainings reports counts, newest date and newest ids first", () => {
  const trainings = [
    training("t-old", ` ${EVIO.toUpperCase()} `, "2026-11-02T10:00:00.000Z", "a.mp3"),
    training("t-new", EVIO, "2026-12-13T09:20:00.000Z", ""),
    training("t-mid", `${EVIO}.`, "2026-11-20T10:00:00.000Z", "c.mp3"),
  ];

  const groups = groupTrainingsByRole(trainings);
  assert.equal(groups.length, 1);
  const [group] = groups;
  assert.equal(group.key, roleKey(EVIO));
  assert.equal(group.trainingCount, 3);
  assert.equal(group.narratedCount, 2);
  assert.equal(group.latestCreatedAt, "2026-12-13T09:20:00.000Z");
  assert.deepEqual(group.trainingIds, ["t-new", "t-mid", "t-old"]);
  assert.match(group.title, /^Data Engineer/);
});

test("different roles form separate groups ordered by latest training", () => {
  const intellias = `Product Manager
Intellias is hiring a product manager for a payments squad.`;
  const groups = groupTrainingsByRole([
    training("e1", EVIO, "2026-12-01T10:00:00.000Z"),
    training("i1", intellias, "2026-12-10T10:00:00.000Z", "i.mp3"),
    training("e2", `  ${EVIO}  `, "2026-12-05T10:00:00.000Z"),
  ]);

  assert.equal(groups.length, 2);
  assert.equal(groups[0].key, roleKey(intellias));
  assert.equal(groups[1].key, roleKey(EVIO));
  assert.equal(groups[0].title, "Product Manager");
  assert.equal(groups[0].trainingCount, 1);
  assert.equal(groups[0].narratedCount, 1);
  assert.deepEqual(groups[0].trainingIds, ["i1"]);
  assert.equal(groups[1].trainingCount, 2);
  assert.equal(groups[1].narratedCount, 0);
  assert.deepEqual(groups[1].trainingIds, ["e2", "e1"]);
});

test("an empty list groups to nothing", () => {
  assert.deepEqual(groupTrainingsByRole([]), []);
});
