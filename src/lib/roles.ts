import { createHash } from "node:crypto";
import { getJobTitle } from "./jobTitle";

/**
 * Roles are derived, never stored: every training carries the job description
 * it was built from, so grouping by a deterministic key from that text works
 * retroactively and needs no migration or backfill.
 */

/** The parts of a training row the grouping needs; keeps this module pure. */
export type RoleTraining = {
  id: string;
  jobDescription: string;
  createdAt: string;
  /** Storage path of the narration; empty/null means "not narrated yet". */
  audioPath?: string | null;
};

export type RoleGroup = {
  key: string;
  title: string;
  /** Newest training timestamp in the group (ISO string). */
  latestCreatedAt: string;
  trainingCount: number;
  narratedCount: number;
  /** Newest first. */
  trainingIds: string[];
};

const ZERO_WIDTH = /[\u200b-\u200d\u2060\ufeff]/g;

/**
 * Fold a pasted job description down to the part that identifies the role:
 * lowercase, single spaces, no punctuation. Punctuation and line breaks are
 * exactly what varies between two pastes of the same advert (trailing periods,
 * smart quotes, bullet characters), so dropping them keeps one role together
 * while the words themselves still separate different roles.
 */
export function normaliseJobDescription(jobDescription: string): string {
  return (jobDescription ?? "")
    .normalize("NFKC")
    .toLowerCase()
    .replace(ZERO_WIDTH, "")
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Short, stable, URL-safe key for a role: the first 12 base36 digits of the
 * SHA-256 of the normalised description. Always 12 [0-9a-z] characters, even
 * for an empty or very short description.
 */
export function roleKey(jobDescription: string): string {
  const digest = createHash("sha256")
    .update(normaliseJobDescription(jobDescription), "utf8")
    .digest("hex");
  return BigInt(`0x${digest}`)
    .toString(36)
    .padStart(12, "0")
    .slice(0, 12);
}

function narrated(training: RoleTraining): boolean {
  return typeof training.audioPath === "string" && training.audioPath.trim() !== "";
}

function timestamp(value: string): number {
  const parsed = Date.parse(value);
  return Number.isNaN(parsed) ? 0 : parsed;
}

/**
 * Group trainings by role key, newest role first. Within a group trainings are
 * also newest first, so `trainingIds[0]` is the most recent session.
 */
export function groupTrainingsByRole(trainings: RoleTraining[]): RoleGroup[] {
  const byKey = new Map<string, RoleTraining[]>();

  for (const training of trainings) {
    const key = roleKey(training.jobDescription);
    const bucket = byKey.get(key);
    if (bucket) {
      bucket.push(training);
    } else {
      byKey.set(key, [training]);
    }
  }

  const groups: RoleGroup[] = [];

  for (const [key, bucket] of byKey) {
    // Newest first; the input order is not assumed.
    bucket.sort((a, b) => timestamp(b.createdAt) - timestamp(a.createdAt));
    const newest = bucket[0];
    groups.push({
      key,
      title: getJobTitle(newest.jobDescription),
      latestCreatedAt: newest.createdAt,
      trainingCount: bucket.length,
      narratedCount: bucket.filter(narrated).length,
      trainingIds: bucket.map((training) => training.id),
    });
  }

  return groups.sort((a, b) => {
    const delta = timestamp(b.latestCreatedAt) - timestamp(a.latestCreatedAt);
    return delta !== 0 ? delta : a.key.localeCompare(b.key);
  });
}
