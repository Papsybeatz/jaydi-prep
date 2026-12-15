/**
 * When the narrated audio no longer matches the lecture text.
 *
 * Editing a lecture is free and never touches the stored audio, so the audio
 * object survives the edit. Two timestamps decide whether it still describes
 * the current text:
 *
 * - `audioGeneratedAt`: when the current audio was finalised
 * - `lectureEditedAt`: when the text was last hand-edited
 *
 * The rule is deliberately conservative: audio with no generation timestamp is
 * stale once the text has been edited, because there is no evidence it was made
 * from the current text. A lecture that was never edited can never be stale.
 *
 * Framework-free so the truth table is unit-testable without a server.
 */

export type NarrationTimestampsLike = {
  audioPath: string | null | undefined;
  audioGeneratedAt?: string | null;
  lectureEditedAt?: string | null;
};

/**
 * Whether the stored audio was generated from an earlier version of the text.
 *
 *   no audio                  -> false (nothing to update)
 *   no edit                   -> false (text never changed)
 *   audio newer than edit     -> false (current)
 *   audio older than edit     -> true
 *   audio with null timestamp -> true (cannot prove it is current)
 */
export function isNarrationStale(training: NarrationTimestampsLike): boolean {
  if (!training.audioPath) {
    return false;
  }
  if (!training.lectureEditedAt) {
    return false;
  }
  if (!training.audioGeneratedAt) {
    return true;
  }

  const generated = Date.parse(training.audioGeneratedAt);
  const edited = Date.parse(training.lectureEditedAt);
  if (Number.isNaN(generated) || Number.isNaN(edited)) {
    return true;
  }

  return generated < edited;
}
