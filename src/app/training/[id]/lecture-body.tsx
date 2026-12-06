import type { ReactNode } from "react";
import { parseLectureHeadings } from "@/lib/lecture";
import styles from "./lecture-body.module.css";

/**
 * Hand-rolled markdown renderer for the assembled lecture.
 *
 * The generated lecture is plain-ish markdown: numbered section headings,
 * paragraphs, bullet and ordered lists, bold/code inline spans, and the
 * occasional pipe table. We render those as real elements (and real tables)
 * rather than a wall of <pre> text. No markdown dependency is used.
 */

const HEADING = /^(#{1,6})\s+(.+?)\s*#*\s*$/;
const BULLET = /^[-*+]\s+(.*)$/;
const NUMBERED = /^(\d+)[.)]\s+(.*)$/;
const RULE = /^-{3,}$/;
const TABLE_ROW = /^\|/;
const TABLE_DIVIDER = /^\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?$/;

function inline(text: string, keyPrefix: string): ReactNode[] {
  const parts = text
    .split(/(\*\*[^*]+\*\*|`[^`]+`|\*[^*\s][^*]*\*)/g)
    .filter(Boolean);
  return parts.map((part, index) => {
    const key = `${keyPrefix}-${index}`;
    if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
      return <strong key={key}>{part.slice(2, -2)}</strong>;
    }
    if (part.startsWith("`") && part.endsWith("`") && part.length > 2) {
      return <code key={key}>{part.slice(1, -1)}</code>;
    }
    if (part.startsWith("*") && part.endsWith("*") && part.length > 2) {
      return <em key={key}>{part.slice(1, -1)}</em>;
    }
    return <span key={key}>{part}</span>;
  });
}

function splitRow(line: string): string[] {
  return line
    .trim()
    .replace(/^\|/, "")
    .replace(/\|$/, "")
    .split("|")
    .map((cell) => cell.trim());
}

export default function LectureBody({ lectureText }: { lectureText: string }) {
  const lines = lectureText.replace(/\r\n/g, "\n").split("\n");
  const headingsByLine = new Map(
    parseLectureHeadings(lectureText).map((heading) => [heading.line, heading]),
  );

  const blocks: ReactNode[] = [];
  let paragraph: string[] = [];
  let bullets: string[] = [];
  let numbered: string[] = [];
  let table: string[] = [];

  const flushParagraph = () => {
    if (paragraph.length === 0) {
      return;
    }
    const text = paragraph.join(" ");
    // A single short all-caps line at the very top is the lecture's kicker
    // ("ROLE EMBODIMENT LECTURE"), not body copy.
    const isKicker =
      blocks.length === 0 &&
      paragraph.length === 1 &&
      /^[A-Z0-9 &/'’,.-]{4,70}$/.test(text) &&
      /[A-Z]/.test(text) &&
      text === text.toUpperCase();
    blocks.push(
      <p
        key={`p-${blocks.length}`}
        className={isKicker ? styles.kicker : undefined}
      >
        {inline(text, `p-${blocks.length}`)}
      </p>,
    );
    paragraph = [];
  };

  const flushBullets = () => {
    if (bullets.length === 0) {
      return;
    }
    const items = bullets;
    blocks.push(
      <ul key={`ul-${blocks.length}`} className={styles.list}>
        {items.map((item, index) => (
          <li key={index}>{inline(item, `ul-${blocks.length}-${index}`)}</li>
        ))}
      </ul>,
    );
    bullets = [];
  };

  const flushNumbered = () => {
    if (numbered.length === 0) {
      return;
    }
    const items = numbered;
    blocks.push(
      <ol key={`ol-${blocks.length}`} className={styles.list}>
        {items.map((item, index) => (
          <li key={index}>{inline(item, `ol-${blocks.length}-${index}`)}</li>
        ))}
      </ol>,
    );
    numbered = [];
  };

  const flushTable = () => {
    if (table.length === 0) {
      return;
    }
    const rows = table;
    table = [];

    const bodyRows = rows.filter(
      (_, index) => index === 0 || !TABLE_DIVIDER.test(rows[index].trim()),
    );
    const header = splitRow(bodyRows[0]);
    const rest = bodyRows.slice(1);

    blocks.push(
      <div key={`table-${blocks.length}`} className={styles.tableWrap}>
        <table className={styles.table}>
          <thead>
            <tr>
              {header.map((cell, index) => (
                <th key={index} scope="col">
                  {inline(cell, `th-${blocks.length}-${index}`)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rest.map((row, rowIndex) => (
              <tr key={rowIndex}>
                {splitRow(row).map((cell, cellIndex) => (
                  <td key={cellIndex}>
                    {inline(cell, `td-${blocks.length}-${rowIndex}-${cellIndex}`)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>,
    );
  };

  const flushAll = () => {
    flushParagraph();
    flushBullets();
    flushNumbered();
    flushTable();
  };

  lines.forEach((rawLine, lineIndex) => {
    const line = rawLine.trimEnd();

    if (!line.trim()) {
      flushAll();
      return;
    }

    const heading = headingsByLine.get(lineIndex);
    if (heading) {
      flushAll();
      const content = inline(heading.title, `h-${blocks.length}`);
      if (heading.level <= 2) {
        blocks.push(
          <h2 key={`h-${blocks.length}`} id={heading.id} className={styles.section}>
            {content}
          </h2>,
        );
      } else {
        blocks.push(
          <h3 key={`h-${blocks.length}`} id={heading.id} className={styles.subsection}>
            {content}
          </h3>,
        );
      }
      return;
    }

    // A markdown heading the section parser did not treat as a numbered
    // section (no number in the text) still deserves heading markup.
    const markdownHeading = line.match(HEADING);
    if (markdownHeading) {
      flushAll();
      const content = inline(markdownHeading[2], `h-${blocks.length}`);
      blocks.push(
        markdownHeading[1].length <= 2 ? (
          <h2 key={`h-${blocks.length}`} className={styles.section}>
            {content}
          </h2>
        ) : (
          <h3 key={`h-${blocks.length}`} className={styles.subsection}>
            {content}
          </h3>
        ),
      );
      return;
    }

    if (RULE.test(line.trim())) {
      flushAll();
      blocks.push(<hr key={`hr-${blocks.length}`} className={styles.rule} />);
      return;
    }

    if (TABLE_ROW.test(line.trim())) {
      flushParagraph();
      flushBullets();
      flushNumbered();
      table.push(line.trim());
      return;
    }

    const bullet = line.match(BULLET);
    if (bullet) {
      flushParagraph();
      flushNumbered();
      flushTable();
      bullets.push(bullet[1]);
      return;
    }

    const ordered = line.match(NUMBERED);
    if (ordered) {
      flushParagraph();
      flushBullets();
      flushTable();
      numbered.push(ordered[2]);
      return;
    }

    flushBullets();
    flushNumbered();
    flushTable();
    paragraph.push(line.trim());
  });

  flushAll();

  return <div className={styles.lecture}>{blocks}</div>;
}
