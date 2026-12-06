import type { ReactNode } from "react";

/**
 * Minimal markdown renderer for the assembled lecture.
 *
 * The lecture is generated as plain-ish markdown (headings, bullets, numbered
 * lists, occasional tables). Rendering it as real elements keeps it readable
 * instead of dumping a wall of preformatted text. Tables are rendered as
 * monospaced text, which is acceptable for this content and avoids a table
 * parser.
 */

const HEADING = /^(#{1,6})\s+(.*)$/;
const BULLET = /^[-*]\s+(.*)$/;
const NUMBERED = /^(\d+)[.)]\s+(.*)$/;
const RULE = /^-{3,}$/;
const TABLE_ROW = /^\|/;

function inline(text: string, keyPrefix: string): ReactNode[] {
  const parts = text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g).filter(Boolean);
  return parts.map((part, index) => {
    const key = `${keyPrefix}-${index}`;
    if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
      return <strong key={key}>{part.slice(2, -2)}</strong>;
    }
    if (part.startsWith("`") && part.endsWith("`") && part.length > 2) {
      return <code key={key}>{part.slice(1, -1)}</code>;
    }
    return <span key={key}>{part}</span>;
  });
}

function headingStyle(level: number) {
  if (level <= 2) {
    return { fontSize: 23, lineHeight: 1.3, margin: "30px 0 10px" };
  }
  if (level === 3) {
    return { fontSize: 19, lineHeight: 1.35, margin: "22px 0 8px" };
  }
  return { fontSize: 17, lineHeight: 1.4, margin: "18px 0 6px" };
}

export default function LectureBody({ lectureText }: { lectureText: string }) {
  const lines = lectureText.replace(/\r\n/g, "\n").split("\n");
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
    blocks.push(
      <p key={`p-${blocks.length}`} style={{ margin: "0 0 14px" }}>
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
      <ul key={`ul-${blocks.length}`} style={{ margin: "0 0 16px", paddingLeft: 24 }}>
        {items.map((item, index) => (
          <li key={index} style={{ marginBottom: 6 }}>
            {inline(item, `ul-${blocks.length}-${index}`)}
          </li>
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
      <ol key={`ol-${blocks.length}`} style={{ margin: "0 0 16px", paddingLeft: 24 }}>
        {items.map((item, index) => (
          <li key={index} style={{ marginBottom: 6 }}>
            {inline(item, `ol-${blocks.length}-${index}`)}
          </li>
        ))}
      </ol>,
    );
    numbered = [];
  };
  const flushTable = () => {
    if (table.length === 0) {
      return;
    }
    blocks.push(
      <pre
        key={`table-${blocks.length}`}
        style={{
          margin: "0 0 16px",
          padding: "10px 12px",
          overflowX: "auto",
          border: "1px solid #e7dfe0",
          borderRadius: 8,
          background: "#fafbf8",
          fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace",
          fontSize: 14,
          lineHeight: 1.6,
        }}
      >
        {table.join("\n")}
      </pre>,
    );
    table = [];
  };
  const flushAll = () => {
    flushParagraph();
    flushBullets();
    flushNumbered();
    flushTable();
  };

  for (const rawLine of lines) {
    const line = rawLine.trimEnd();

    if (!line.trim()) {
      flushAll();
      continue;
    }

    const heading = line.match(HEADING);
    if (heading) {
      flushAll();
      const level = heading[1].length;
      const content = inline(heading[2], `h-${blocks.length}`);
      const style = headingStyle(level);
      blocks.push(
        level <= 2 ? (
          <h2 key={`h-${blocks.length}`} style={style}>{content}</h2>
        ) : (
          <h3 key={`h-${blocks.length}`} style={style}>{content}</h3>
        ),
      );
      continue;
    }

    if (RULE.test(line.trim())) {
      flushAll();
      blocks.push(
        <hr
          key={`hr-${blocks.length}`}
          style={{ margin: "26px 0", border: 0, borderTop: "1px solid #e7dfe0" }}
        />,
      );
      continue;
    }

    if (TABLE_ROW.test(line.trim())) {
      flushParagraph();
      flushBullets();
      flushNumbered();
      table.push(line.trim());
      continue;
    }

    const bullet = line.match(BULLET);
    if (bullet) {
      flushParagraph();
      flushNumbered();
      flushTable();
      bullets.push(bullet[1]);
      continue;
    }

    const ordered = line.match(NUMBERED);
    if (ordered) {
      flushParagraph();
      flushBullets();
      flushTable();
      numbered.push(ordered[2]);
      continue;
    }

    flushBullets();
    flushNumbered();
    flushTable();
    paragraph.push(line.trim());
  }

  flushAll();

  return <div>{blocks}</div>;
}
