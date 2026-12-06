import { LECTURE_SECTIONS, type LectureSection } from "@/lib/ai/lectureSections";

export type SectionLoopOutcome =
  | { ok: true }
  | { ok: false; index: number; section: LectureSection; error: unknown };

/**
 * Sequential section writer used by the home page and by the "continue
 * generating" button. It stops at the first failure and reports which section
 * failed, so already-generated sections stay saved and the caller can resume
 * from that index.
 *
 * Kept framework-free so the ordering and failure behaviour can be tested with
 * a mocked generateSection and no network.
 */
export async function runSectionLoop({
  startIndex = 0,
  generateSection,
  onProgress,
}: {
  startIndex?: number;
  generateSection: (section: LectureSection, index: number) => Promise<void>;
  onProgress?: (section: LectureSection, index: number) => void;
}): Promise<SectionLoopOutcome> {
  for (let index = Math.max(0, startIndex); index < LECTURE_SECTIONS.length; index += 1) {
    const section = LECTURE_SECTIONS[index];
    onProgress?.(section, index);
    try {
      await generateSection(section, index);
    } catch (error) {
      return { ok: false, index, section, error };
    }
  }
  return { ok: true };
}
