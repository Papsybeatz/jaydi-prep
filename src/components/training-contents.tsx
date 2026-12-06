import Link from "next/link";
import type { LectureHeading } from "@/lib/lecture";
import styles from "./training-contents.module.css";

/**
 * In-page table of contents built from the headings actually present in the
 * stored lecture. Renders nothing when the parser found no sections, which is
 * the honest fallback for a lecture that has not been written yet.
 */
export default function TrainingContents({
  headings,
}: {
  headings: LectureHeading[];
}) {
  if (headings.length === 0) {
    return null;
  }

  return (
    <nav className={styles.contents} aria-label="Lecture contents">
      <p className={styles.title}>Contents</p>
      <ol className={styles.list}>
        {headings.map((heading) => (
          <li key={heading.id}>
            <Link className={styles.link} href={`#${heading.id}`}>
              {heading.title}
            </Link>
          </li>
        ))}
      </ol>
    </nav>
  );
}
