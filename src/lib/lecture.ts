/**
 * Helpers for reading the stored lecture text.
 *
 * The lecture is generated as plain-ish markdown. Section headings show up in
 * two shapes: numbered lines in caps ("1. UNDERSTANDING THE ROLE") and markdown
 * headings ("## 1. Understanding the role"). The contents list and the renderer
 * share this parser so every anchor id matches the heading it points at.
 */

const MD_HEADING = /^(#{1,6})\s+(.+?)\s*#*\s*$/;
const NUMBERED_HEADING = /^(\d{1,2})[.)]\s+(.+)$/;

export type LectureHeading = {
  /** Stable anchor id, shared with the rendered heading. */
  id: string;
  /** Heading text without the leading number or markdown hashes. */
  title: string;
  /** Section number when the heading is numbered, otherwise null. */
  number: number | null;
  /** Rendered heading level (2 for sections, 3 for sub-headings). */
  level: number;
  /** Zero-based line index in the source text. */
  line: number;
  /** Whether this heading belongs in the table of contents. */
  inContents: boolean;
};

function isCapsTitle(text: string): boolean {
  return (
    text.length <= 90 &&
    /[A-Z]/.test(text) &&
    text === text.toUpperCase() &&
    !/[.!?]$/.test(text)
  );
}

export function parseHeadingLine(
  rawLine: string,
): { title: string; number: number | null; level: number; inContents: boolean } | null {
  const trimmed = rawLine.trim();
  if (!trimmed) {
    return null;
  }

  const markdown = trimmed.match(MD_HEADING);
  const text = markdown ? markdown[2].trim() : trimmed;
  const numbered = text.match(NUMBERED_HEADING);

  if (!numbered) {
    // A plain markdown heading is still a heading, but it is not a numbered
    // lecture section, so it does not join the contents list.
    if (markdown) {
      return {
        title: text,
        number: null,
        level: markdown[1].length <= 2 ? 2 : 3,
        inContents: false,
      };
    }
    return null;
  }

  const number = Number(numbered[1]);
  const title = numbered[2].trim();
  if (!title) {
    return null;
  }

  // A bare numbered line is only a heading when it reads like a title in caps;
  // otherwise it is an ordered-list item inside a paragraph.
  if (!markdown && !isCapsTitle(title)) {
    return null;
  }

  return {
    title,
    number,
    level: markdown && markdown[1].length > 2 ? 3 : 2,
    inContents: true,
  };
}

export function parseLectureHeadings(lectureText: string): LectureHeading[] {
  const lines = lectureText.replace(/\r\n/g, "\n").split("\n");
  const usedIds = new Set<string>();
  const headings: LectureHeading[] = [];

  lines.forEach((line, index) => {
    const parsed = parseHeadingLine(line);
    if (!parsed) {
      return;
    }

    const base =
      parsed.number !== null && parsed.inContents
        ? `lecture-section-${parsed.number}`
        : `lecture-heading-${index}`;
    let id = base;
    let suffix = 2;
    while (usedIds.has(id)) {
      id = `${base}-${suffix}`;
      suffix += 1;
    }
    usedIds.add(id);

    headings.push({ ...parsed, id, line: index });
  });

  return headings;
}
