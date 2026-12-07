"use client";

import { useRef, useState } from "react";
import ListenInBrowser from "@/app/training/[id]/listen-in-browser";
import { trackEvent } from "@/lib/analytics/client";

type Status = "idle" | "loading" | "ready" | "error" | "fallback";

/**
 * The free teaser. It asks the server for the first few minutes of the real
 * narration — same provider, same voice as the paid audio — and only falls
 * back to the device voice when the deployment has no TTS key.
 */
export default function TeaserPlayer({
  trainingId,
  fallbackText,
  label = "Play a 3-minute preview",
  note = "The first few minutes of the real narration, in the same voice as the full audio.",
  fallbackLabel = "Play a short preview",
}: {
  trainingId: string;
  fallbackText: string;
  label?: string;
  note?: string;
  fallbackLabel?: string;
}) {
  const [status, setStatus] = useState<Status>("idle");
  const [audioUrl, setAudioUrl] = useState("");
  const [error, setError] = useState("");
  const reportedPlay = useRef(false);

  async function loadTeaser() {
    if (status === "loading") {
      return;
    }
    setStatus("loading");
    setError("");
    reportedPlay.current = false;

    try {
      const response = await fetch(`/api/train/${trainingId}/teaser`, {
        method: "POST",
      });
      const data = (await response.json().catch(() => ({}))) as {
        audioUrl?: string;
        error?: string;
        configured?: boolean;
      };

      if (response.status === 503 && data.configured === false) {
        setStatus("fallback");
        return;
      }

      if (!response.ok || !data.audioUrl) {
        throw new Error(data.error || "Could not prepare the preview.");
      }

      setAudioUrl(data.audioUrl);
      setStatus("ready");
    } catch (loadError) {
      setError(
        loadError instanceof Error
          ? loadError.message
          : "Could not prepare the preview.",
      );
      setStatus("error");
    }
  }

  if (status === "fallback") {
    return (
      <ListenInBrowser
        text={fallbackText}
        label={fallbackLabel}
        note="Narrated previews are not configured on this deployment, so this plays in your device's voice."
      />
    );
  }

  if (status === "ready") {
    return (
      <section
        aria-label="Lecture audio preview"
        style={{
          border: "1px solid #e0e5de",
          borderRadius: 10,
          marginBottom: 18,
          padding: "14px 16px",
        }}
      >
        <audio
          autoPlay
          controls
          preload="metadata"
          src={audioUrl}
          onPlay={() => {
            if (!reportedPlay.current) {
              reportedPlay.current = true;
              trackEvent("teaser_play", { trainingId });
            }
          }}
          onEnded={() => trackEvent("teaser_complete", { trainingId })}
          style={{ display: "block", width: "100%" }}
        >
          Your browser does not support audio playback.
        </audio>
        <p style={{ color: "#586158", fontSize: 14, margin: "10px 0 0" }}>{note}</p>
      </section>
    );
  }

  return (
    <section
      aria-label="Lecture audio preview"
      style={{
        border: "1px solid #e0e5de",
        borderRadius: 10,
        marginBottom: 18,
        padding: "14px 16px",
      }}
    >
      <button
        type="button"
        onClick={loadTeaser}
        disabled={status === "loading"}
        style={{
          background: "#1f2a1f",
          border: "none",
          borderRadius: 8,
          color: "#fff",
          cursor: status === "loading" ? "default" : "pointer",
          fontSize: 15,
          fontWeight: 600,
          opacity: status === "loading" ? 0.7 : 1,
          padding: "10px 18px",
        }}
      >
        {status === "loading" ? "Preparing the narrated preview…" : label}
      </button>
      {error ? (
        <p role="alert" style={{ color: "#a3311f", fontSize: 14, margin: "10px 0 0" }}>
          {error}
        </p>
      ) : (
        <p style={{ color: "#586158", fontSize: 14, margin: "10px 0 0" }}>
          {status === "loading"
            ? "This takes a few seconds the first time. Later plays are instant."
            : note}
        </p>
      )}
    </section>
  );
}
