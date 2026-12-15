import { LECTURE_SECTIONS, type LectureSection } from "./lectureSections";

export type SectionLoopOutcome =
  | { ok: true }
  | { ok: false; index: number; section: LectureSection; error: unknown };

/**
 * Sequential section writer used by the home page and by the regenerate /
 * continue flows. It stops at the first failure and reports which section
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

/**
 * "Writing section 3 of 8" — one formatter for every progress line, so the
 * count can never drift between the home page, regenerate and continue flows.
 */
export function formatSectionProgress(index: number, title?: string): string {
  const base = `Writing section ${index + 1} of ${LECTURE_SECTIONS.length}`;
  return title ? `${base} — ${title}` : base;
}

type FetchLike = typeof fetch;

/**
 * Write exactly one section for a training through /api/train/[id]/section.
 *
 * This is the single client-side request shape shared by every entry point
 * (home, continue-generating, regenerate), so the loop, the error wording and
 * the "read text before JSON" handling cannot drift between them. `fetchImpl`
 * exists so the loop can be tested without a network.
 */
export async function requestSection({
  trainingId,
  section,
  fetchImpl = fetch,
}: {
  trainingId: string;
  section: Pick<LectureSection, "id">;
  fetchImpl?: FetchLike;
}): Promise<void> {
  const response = await fetchImpl(`/api/train/${trainingId}/section`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ sectionId: section.id }),
  });

  // Read text first: a crashed serverless function returns an empty body, and
  // response.json() would surface as "Unexpected end of JSON input".
  const raw = await response.text();
  let result: { error?: string } = {};
  try {
    result = JSON.parse(raw) as { error?: string };
  } catch {
    throw new Error(`the server returned an unreadable response (HTTP ${response.status})`);
  }

  if (!response.ok) {
    throw new Error(result.error || `the section request failed (HTTP ${response.status})`);
  }
}
