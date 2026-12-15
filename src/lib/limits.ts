/**
 * Cost caps.
 *
 * A free signup spends real money (a lecture section per request plus a teaser), so
 * every expensive action is capped per user over a rolling 24 hours. The
 * numbers live here, and only here, and each one can be overridden from the
 * environment without a code change.
 *
 * The decision logic is pure: the API routes fetch timestamps with a
 * Supabase query scoped by RLS, then hand them to `evaluateLimit`, which is
 * what the tests exercise.
 */

export const LIMIT_WINDOW_HOURS = 24;
export const LIMIT_WINDOW_MS = LIMIT_WINDOW_HOURS * 60 * 60 * 1000;

export const LIMIT_ENV = {
  training: "DAILY_TRAINING_LIMIT",
  regenerate: "DAILY_REGENERATE_LIMIT",
  teaser: "DAILY_TEASER_LIMIT",
} as const;

export const DEFAULT_LIMITS = {
  training: 8,
  regenerate: 3,
  teaser: 12,
} as const;

export type LimitKind = keyof typeof DEFAULT_LIMITS;

/** Human nouns used in the message the reader sees. */
const LIMIT_NOUN: Record<LimitKind, { one: string; many: string }> = {
  training: { one: "lecture", many: "lectures" },
  regenerate: { one: "lecture regeneration", many: "lecture regenerations" },
  teaser: { one: "audio preview", many: "audio previews" },
};

function positiveInt(value: string | undefined, fallback: number): number {
  const parsed = Number.parseInt((value ?? "").trim(), 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

/**
 * Read a cap at call time, so an env change (or a test) takes effect without
 * reloading the module. Values that are missing, non-numeric or < 1 fall back
 * to the default rather than accidentally disabling the cap.
 */
export function getLimit(
  kind: LimitKind,
  env: Record<string, string | undefined> = process.env,
): number {
  return positiveInt(env[LIMIT_ENV[kind]], DEFAULT_LIMITS[kind]);
}

export const getDailyTrainingLimit = (): number => getLimit("training");
export const getDailyRegenerateLimit = (): number => getLimit("regenerate");
export const getDailyTeaserLimit = (): number => getLimit("teaser");

/** ISO timestamp for the start of the rolling window, for a Supabase `gte`. */
export function windowStartIso(now: number = Date.now()): string {
  return new Date(now - LIMIT_WINDOW_MS).toISOString();
}

function toMs(value: string | number | Date): number {
  if (typeof value === "number") {
    return value;
  }
  if (value instanceof Date) {
    return value.getTime();
  }
  return Date.parse(value);
}

/**
 * Keep only the rows inside the rolling window. Anything older than 24 hours
 * has already rolled out of the window and must not count toward the cap.
 */
export function withinWindow(
  timestamps: readonly (string | number | Date)[],
  now: number = Date.now(),
  windowMs: number = LIMIT_WINDOW_MS,
): number[] {
  const cutoff = now - windowMs;
  return timestamps
    .map(toMs)
    .filter((ms) => Number.isFinite(ms) && ms > cutoff && ms <= now);
}

export function countWithinWindow(
  timestamps: readonly (string | number | Date)[],
  now: number = Date.now(),
  windowMs: number = LIMIT_WINDOW_MS,
): number {
  return withinWindow(timestamps, now, windowMs).length;
}

/**
 * Seconds until the oldest row in the window leaves it, i.e. when the user
 * gets headroom back. At least one second, so a client never sees 0.
 */
export function secondsUntilReset(
  timestamps: readonly (string | number | Date)[],
  now: number = Date.now(),
  windowMs: number = LIMIT_WINDOW_MS,
): number {
  const rows = withinWindow(timestamps, now, windowMs);
  if (rows.length === 0) {
    return Math.ceil(windowMs / 1000);
  }
  const oldest = Math.min(...rows);
  return Math.max(1, Math.ceil((oldest + windowMs - now) / 1000));
}

export function limitMessage(
  kind: LimitKind,
  limit: number,
  retryAfterSeconds: number,
): string {
  const hours = Math.max(1, Math.ceil(retryAfterSeconds / 3600));
  const noun = limit === 1 ? LIMIT_NOUN[kind].one : LIMIT_NOUN[kind].many;
  return `You have reached today's limit of ${limit} ${noun}. It resets in ${hours} hour${hours === 1 ? "" : "s"}.`;
}

export type LimitEvaluation =
  | { allowed: true; limit: number }
  | { allowed: false; limit: number; retryAfter: number; message: string };

/**
 * The single decision point: are there fewer rows in the window than the cap?
 * `retryAfter` is seconds; the message is what the client displays verbatim.
 */
export function evaluateLimit({
  kind,
  timestamps,
  limit,
  now = Date.now(),
  windowMs = LIMIT_WINDOW_MS,
}: {
  kind: LimitKind;
  timestamps: readonly (string | number | Date)[];
  limit: number;
  now?: number;
  windowMs?: number;
}): LimitEvaluation {
  const used = countWithinWindow(timestamps, now, windowMs);
  if (used < limit) {
    return { allowed: true, limit };
  }
  const retryAfter = secondsUntilReset(timestamps, now, windowMs);
  return {
    allowed: false,
    limit,
    retryAfter,
    message: limitMessage(kind, limit, retryAfter),
  };
}

/** The JSON body for a rejected request (always HTTP 429). */
export function limitExceededBody(
  evaluation: Extract<LimitEvaluation, { allowed: false }>,
): { error: string; limit: number; retryAfter: number } {
  return {
    error: evaluation.message,
    limit: evaluation.limit,
    retryAfter: evaluation.retryAfter,
  };
}
