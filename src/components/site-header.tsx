import Link from "next/link";
import styles from "./site-header.module.css";

/**
 * Shared sticky site header: the jaydi lockup plus the two primary routes.
 * Deliberately plain so it can sit above reader, history and marketing pages.
 */
export default function SiteHeader({ current }: { current?: "new" | "history" }) {
  return (
    <header className={styles.header}>
      <div className={styles.inner}>
        <Link className={styles.brand} href="/" aria-label="Jaydi home">
          <span className={styles.brandMark} aria-hidden="true">
            <svg
              width="17"
              height="17"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth={1.8}
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="m12 3 1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8L12 3Z" />
              <path d="m19 14 .9 2.1L22 17l-2.1.9L19 20l-.9-2.1L16 17l2.1-.9L19 14Z" />
            </svg>
          </span>
          <span className={styles.brandWord}>
            jaydi<span className={styles.brandDot}>.</span>
          </span>
        </Link>

        <nav className={styles.nav} aria-label="Main navigation">
          <Link
            className={`${styles.navLink} ${current === "new" ? styles.navLinkActive : ""}`}
            href="/"
          >
            New training
          </Link>
          <Link
            className={`${styles.navLink} ${current === "history" ? styles.navLinkActive : ""}`}
            href="/history"
          >
            History
          </Link>
        </nav>
      </div>
    </header>
  );
}
