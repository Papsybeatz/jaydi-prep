"use client";

import Link from "next/link";
import { useState } from "react";
import NarrationAction from "@/app/training/[id]/narration-action";

/**
 * Calm, warm notice shown when the stored narration was made from an earlier
 * version of the lecture. Both actions are explicit: updating spends one
 * credit through the existing narration flow, keeping the audio changes
 * nothing and only dismisses the notice for this view.
 */
export default function StaleAudioNotice({
  trainingId,
  credits,
}: {
  trainingId: string;
  credits: number;
}) {
  const [dismissed, setDismissed] = useState(false);

  if (dismissed) {
    return null;
  }

  return (
    <section
      aria-label="Narration is out of date"
      style={{
        margin: "0 0 32px",
        padding: "18px 20px",
        border: "1px solid #ecdfc4",
        borderRadius: 12,
        background: "#fbf6ec",
        color: "#6b5a33",
      }}
    >
      <p
        style={{
          margin: "0 0 6px",
          color: "#6b5a33",
          fontSize: 11.5,
          fontWeight: 750,
          letterSpacing: "0.12em",
          textTransform: "uppercase",
        }}
      >
        Audio narration
      </p>
      <h2 style={{ margin: "0 0 8px", color: "#4a3c20", fontSize: 20, lineHeight: 1.3 }}>
        This audio is from an earlier version of the lecture
      </h2>
      <p style={{ margin: "0 0 16px", maxWidth: "62ch", color: "#6b5a33", lineHeight: 1.6 }}>
        You edited the text after this narration was made, so the audio above no
        longer matches what you&apos;ll read. Your current audio stays exactly
        where it is until you choose to update it.
      </p>

      <div style={{ display: "flex", flexWrap: "wrap", gap: 10, alignItems: "center" }}>
        {credits > 0 ? (
          <NarrationAction
            trainingId={trainingId}
            credits={credits}
            label="Update narration — 1 credit"
          />
        ) : (
          <Link
            href="/pricing"
            style={{
              display: "inline-flex",
              alignItems: "center",
              minHeight: 42,
              padding: "0 18px",
              borderRadius: 9,
              background: "#8b2333",
              color: "#ffffff",
              fontSize: 15,
              fontWeight: 650,
              textDecoration: "none",
            }}
          >
            Update narration — 1 credit
          </Link>
        )}
        <button
          type="button"
          onClick={() => setDismissed(true)}
          style={{
            minHeight: 42,
            padding: "0 16px",
            border: "1px solid #d9c9a5",
            borderRadius: 9,
            background: "transparent",
            color: "#6b5a33",
            cursor: "pointer",
            font: "inherit",
            fontSize: 15,
            fontWeight: 600,
          }}
        >
          Keep the current audio
        </button>
      </div>
    </section>
  );
}
