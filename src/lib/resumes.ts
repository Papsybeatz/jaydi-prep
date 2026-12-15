import { createHash } from "node:crypto";
import { roleKey } from "./roles";

/**
 * Saved resumes are derived, never stored: every training row keeps the resume
 * text it was built from, so grouping trainings by a deterministic key over
 * that text reconstructs the user's resume library retroactively, with no table
 * and no backfill.
 */

/** The parts of a training row the grouping needs; keeps this module pure. */
export type ResumeTraining = {
  id: string;
  resume: string;
  jobDescription: string;
  createdAt: string;
};

export type ResumeGroup = {
  key: string;
  /** The most recent version of this resume, as submitted. */
  text: string;
  /** Oldest training timestamp in the group (ISO string). */
  firstUsedAt: string;
  /** Newest training timestamp in the group (ISO string). */
  lastUsedAt: string;
  trainingCount: number;
  /** Distinct roles (by roleKey) this resume was used for. */
  roleCount: number;
};

const ZERO_WIDTH = /[\u200b-\u200d\u2060\ufeff]/g;

/**
 * Fold pasted resume text down to the part that identifies it: lowercase,
 * single spaces, no punctuation. Case, line endings, NBSPs, zero-width marks,
 * bullet characters and trailing punctuation are exactly what varies between
 * two copies of the same resume, so dropping them keeps one resume together
 * while the words themselves still separate different resumes.
 */
export function normaliseResumeText(text: string): string {
  return (text ?? "")
    .normalize("NFKC")
    .toLowerCase()
    .replace(ZERO_WIDTH, "")
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Short, stable, URL-safe key for a resume: the first 12 base36 digits of the
 * SHA-256 of the normalised text. Always 12 [0-9a-z] characters, even for an
 * empty or very short resume.
 */
export function resumeKey(text: string): string {
  const digest = createHash("sha256")
    .update(normaliseResumeText(text), "utf8")
    .digest("hex");
  return BigInt(`0x${digest}`)
    .toString(36)
    .padStart(12, "0")
    .slice(0, 12);
}

/**
 * A single-line excerpt of resume text: whitespace collapsed, cut on a word
 * boundary at or before `maxChars` (the ellipsis counts toward the cap) and
 * finished with "…" only when something was cut.
 */
export function resumePreview(text: string, maxChars: number): string {
  const single = (text ?? "").replace(/\s+/g, " ").trim();
  const cap = Math.max(1, Math.floor(maxChars));
  if (single.length <= cap) {
    return single;
  }

  // Leave room for the ellipsis so the result never exceeds the cap.
  const room = cap - 1;
  const slice = single.slice(0, room);
  const lastSpace = slice.lastIndexOf(" ");
  const cut = (lastSpace > 0 ? slice.slice(0, lastSpace) : slice).trimEnd();
  return `${cut || slice}…`;
}

function timestamp(value: string): number {
  const parsed = Date.parse(value);
  return Number.isNaN(parsed) ? 0 : parsed;
}

/**
 * Group trainings by resume key, most recently used first. Empty resumes are
 * skipped (a blank field is not a saved resume). Within a group the newest
 * training supplies `text`, so an edited-after-upload copy wins over an older
 * paste of the same resume.
 */
export function distinctResumes(trainings: ResumeTraining[]): ResumeGroup[] {
  const byKey = new Map<string, ResumeTraining[]>();

  for (const training of trainings) {
    if (!training.resume || training.resume.trim() === "") {
      continue;
    }
    const key = resumeKey(training.resume);
    const bucket = byKey.get(key);
    if (bucket) {
      bucket.push(training);
    } else {
      byKey.set(key, [training]);
    }
  }

  const groups: ResumeGroup[] = [];

  for (const [key, bucket] of byKey) {
    // Newest first; the input order is not assumed.
    bucket.sort((a, b) => timestamp(b.createdAt) - timestamp(a.createdAt));
    const newest = bucket[0];
    const oldest = bucket[bucket.length - 1];
    groups.push({
      key,
      text: newest.resume,
      firstUsedAt: oldest.createdAt,
      lastUsedAt: newest.createdAt,
      trainingCount: bucket.length,
      roleCount: new Set(bucket.map((t) => roleKey(t.jobDescription))).size,
    });
  }

  return groups.sort((a, b) => {
    const delta = timestamp(b.lastUsedAt) - timestamp(a.lastUsedAt);
    return delta !== 0 ? delta : a.key.localeCompare(b.key);
  });
}
