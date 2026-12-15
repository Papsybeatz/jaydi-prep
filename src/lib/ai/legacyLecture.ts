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
  /**
   * Set when the owner edited the lecture by hand. An edited lecture has its
   * stored section map cleared, so `sections` alone would misread it as a
   * truncated legacy row — the timestamp is what marks it complete.
   */
  lectureEditedAt?: string | null;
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
 * - lectureEditedAt set -> hand-edited, complete by definition, never legacy
 * - sections present  -> modern, not legacy
 * - sections empty + text present -> legacy, actionable
 * - sections empty + text empty -> unfinished row owned by continue-generating
 *
 * The edit check comes first because saving an edit clears `sections`: without
 * it, the user would be told to regenerate the text they just wrote.
 */
export function isLegacyTruncatedLecture(training: LegacyLectureLike): boolean {
  if (training.lectureEditedAt) {
    return false;
  }
  return !hasStoredSections(training.sections) && training.lectureText.trim().length > 0;
}
