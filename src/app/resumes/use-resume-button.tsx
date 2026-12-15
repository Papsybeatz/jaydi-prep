"use client";

import { useRouter } from "next/navigation";
import { stashPendingResume } from "@/lib/pendingResume";
import styles from "./resumes.module.css";

/**
 * Hand a saved resume to the home page without an API call: write the text to
 * sessionStorage, then navigate. The home page reads and clears it on mount.
 * sessionStorage can throw (Safari private mode, disabled storage, quota), so
 * every access is guarded; navigation still happens either way.
 */
export default function UseResumeButton({
  text,
  label,
}: {
  text: string;
  label?: string;
}) {
  const router = useRouter();

  function handleClick() {
    stashPendingResume(text);
    router.push("/");
  }

  return (
    <button type="button" className={styles.useButton} onClick={handleClick}>
      {label ?? "Use this resume"}
    </button>
  );
}
