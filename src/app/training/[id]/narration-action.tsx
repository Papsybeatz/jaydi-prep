"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

/**
 * The one place a narration is requested from the UI. Both the top buy panel
 * and the closing prompt below the lecture use this, so the credit logic and
 * its error handling exist once.
 */
export default function NarrationAction({
  trainingId,
  credits,
  variant = "primary",
  label,
}: {
  trainingId: string;
  credits: number;
  variant?: "primary" | "quiet";
  label?: string;
}) {
  const router = useRouter();
  const [narrating, setNarrating] = useState(false);
  const [error, setError] = useState("");

  async function addNarration() {
    setNarrating(true);
    setError("");
    try {
      const response = await fetch(`/api/train/${trainingId}/narration`, {
        method: "POST",
      });
      const data = (await response.json()) as { error?: string };
      if (!response.ok) {
        throw new Error(data.error || "Could not add narration.");
      }
      router.refresh();
    } catch (narrationError) {
      setError(
        narrationError instanceof Error
          ? narrationError.message
          : "Could not add narration.",
      );
      setNarrating(false);
    }
  }

  const primary = variant === "primary";

  return (
    <div>
      <button
        type="button"
        onClick={addNarration}
        disabled={narrating}
        style={{
          background: primary ? "#1f2a1f" : "transparent",
          border: primary ? "none" : "1px solid #c9d1c6",
          borderRadius: 8,
          color: primary ? "#fff" : "#1f2a1f",
          cursor: narrating ? "default" : "pointer",
          fontSize: 15,
          fontWeight: 600,
          opacity: narrating ? 0.7 : 1,
          padding: primary ? "11px 18px" : "9px 15px",
        }}
      >
        {narrating
          ? "Narrating… this can take a minute"
          : (label ?? `Narrate this lecture — 1 credit (${credits} left)`)}
      </button>
      {error && (
        <p role="alert" style={{ color: "#a3311f", fontSize: 14, margin: "10px 0 0" }}>
          {error}
        </p>
      )}
    </div>
  );
}
