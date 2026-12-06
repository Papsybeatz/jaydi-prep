/**
 * Detection for lectures written before sectional generation.
 *
 * Those rows have a non-empty `lectureText` (the old single-call generation)
 * but no stored section bodies, and their text was cut off mid-section by the
 * old token limit. They are safe to *display* but cannot be repaired section by
 * section until the row is reset, so the reader offers an explicit
 * "Regenerate with full structure" action.
 *
 * Kept framework-free and free of imports so it can be unit-tested in isolation
 * and reused by the training reader, the history page and any route.
 */

export type LegacyLectureLike = {
  sections: Record<string, string> | null | undefined;
  lectureText: string;
};

/** Whether a training has at least one stored, non-blank section body. */
export function hasStoredSections(
  sections: Record<string, string> | null | undefined,
): boolean {
  if (!sections) {
    return false;
  }

  return Object.values(sections).some(
    (body) => typeof body === "string" && body.trim().length > 0,
  );
}

/**
 * A legacy (pre-sectional, possibly truncated) lecture is one with no stored
 * sections but existing lecture text.
 *
 * - sections present  -> modern, not legacy
 * - sections empty + text present -> legacy, actionable
 * - sections empty + text empty -> unfinished row owned by continue-generating
 */
export function isLegacyTruncatedLecture(training: LegacyLectureLike): boolean {
  return !hasStoredSections(training.sections) && training.lectureText.trim().length > 0;
}
