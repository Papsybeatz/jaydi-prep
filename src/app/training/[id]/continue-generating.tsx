"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

type MissingSection = { id: string; title: string };

/**
 * Resumes a lecture that never finished. Each click writes the remaining
 * sections in order, one request each, and shows which section is being
 * written. A failed section stops the loop with a retry that resumes from that
 * section — earlier sections stay saved on the server.
 */
export default function ContinueGenerating({
  trainingId,
  missing,
  compact = false,
}: {
  trainingId: string;
  missing: MissingSection[];
  compact?: boolean;
}) {
  const router = useRouter();
  const [isRunning, setIsRunning] = useState(false);
  const [current, setCurrent] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [failedIndex, setFailedIndex] = useState<number | null>(null);

  async function run(fromIndex: number) {
    setIsRunning(true);
    setError("");
    setFailedIndex(null);
    setCurrent(null);

    for (let index = fromIndex; index < missing.length; index += 1) {
      const section = missing[index];
      setCurrent(section.title);
      try {
        const response = await fetch(`/api/train/${trainingId}/section`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ sectionId: section.id }),
        });
        const raw = await response.text();
        let result: { error?: string } = {};
        try {
          result = JSON.parse(raw) as { error?: string };
        } catch {
          throw new Error(`unreadable response (HTTP ${response.status})`);
        }
        if (!response.ok) {
          throw new Error(result.error || `request failed (HTTP ${response.status})`);
        }
      } catch (sectionError) {
        setCurrent(null);
        setFailedIndex(index);
        setError(
          sectionError instanceof Error ? sectionError.message : "something went wrong",
        );
        setIsRunning(false);
        return;
      }
    }

    setCurrent(null);
    setIsRunning(false);
    router.refresh();
  }

  return (
    <section
      aria-label="Continue generating the lecture"
      style={{
        margin: compact ? "0 0 28px" : "8px 0 28px",
        padding: "16px 18px",
        border: "1px solid #e7dfe0",
        borderRadius: 10,
        background: "#fafbf8",
      }}
    >
      {!compact && (
        <>
          <h2 style={{ margin: "0 0 6px", fontSize: 19 }}>This lecture isn&apos;t finished</h2>
          <p style={{ margin: "0 0 12px", color: "#586158", lineHeight: 1.6 }}>
            Generation stopped before every section was written. Continue from
            section {(failedIndex ?? 0) + 1} — sections already saved stay saved.
          </p>
        </>
      )}

      {isRunning && current && (
        <p role="status" style={{ margin: "0 0 10px", fontWeight: 600 }}>
          Writing “{current}”…
        </p>
      )}

      {error && (
        <p role="alert" style={{ margin: "0 0 10px", color: "#a12626" }}>
          “{missing[failedIndex ?? 0]?.title}” didn&apos;t finish: {error}. You can retry it.
        </p>
      )}

      <button
        type="button"
        onClick={() => run(failedIndex ?? 0)}
        disabled={isRunning || missing.length === 0}
        style={{
          minHeight: 42,
          padding: "0 16px",
          border: 0,
          borderRadius: 8,
          background: "#8b2333",
          color: "#fff",
          cursor: isRunning ? "wait" : "pointer",
          font: "inherit",
          fontWeight: 650,
          opacity: isRunning ? 0.7 : 1,
        }}
      >
        {isRunning
          ? "Generating…"
          : failedIndex !== null
            ? `Retry section ${failedIndex + 1} — ${missing[failedIndex]?.title ?? ""}`
            : compact
              ? "Continue generating"
              : "Continue generating the lecture"}
      </button>
    </section>
  );
}
