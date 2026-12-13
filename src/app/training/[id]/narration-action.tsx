"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

type PlanResponse = {
  totalParts: number;
  readyParts: number[];
  nextMissing: number | null;
  alreadyComplete: boolean;
  audioUrl?: string;
  message?: string;
  error?: string;
};

type PartResponse = {
  stored?: boolean;
  cached?: boolean;
  index?: number;
  totalParts?: number;
  error?: string;
};

type FinalizeResponse = {
  audioUrl?: string;
  creditsCharged?: number;
  error?: string;
  missing?: number[];
};

/**
 * Read the body as text first: a crashed serverless invocation returns an
 * empty or HTML body, and response.json() would surface a parser error instead
 * of the real failure.
 */
async function postJson<T>(url: string, body?: unknown): Promise<T> {
  const response = await fetch(url, {
    method: "POST",
    headers: body === undefined ? undefined : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

  const raw = await response.text();
  let result: T & { error?: string };
  try {
    result = JSON.parse(raw) as T & { error?: string };
  } catch {
    throw new Error(`the server returned an unreadable response (HTTP ${response.status})`);
  }

  if (!response.ok) {
    throw new Error(result.error || `the request failed (HTTP ${response.status})`);
  }

  return result;
}

/**
 * Narrate a lecture in parts. Each part is its own serverless request, so a
 * 19k-character lecture no longer has to fit inside one invocation's timeout.
 * The plan call is free and resumable, and the single credit is only spent by
 * finalize — a failed part therefore costs the user nothing.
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
  const [progress, setProgress] = useState("");
  const [error, setError] = useState("");
  const [failedPart, setFailedPart] = useState<{ index: number; total: number } | null>(
    null,
  );
  const [audioUrl, setAudioUrl] = useState("");
  const [alreadyNarrated, setAlreadyNarrated] = useState(false);

  async function addNarration() {
    setNarrating(true);
    setError("");
    setFailedPart(null);
    setProgress("Checking which parts are ready…");

    try {
      const plan = await postJson<PlanResponse>(
        `/api/train/${trainingId}/narration/plan`,
      );

      if (plan.alreadyComplete) {
        setAlreadyNarrated(true);
        setProgress("");
        if (plan.audioUrl) {
          setAudioUrl(plan.audioUrl);
          router.refresh();
        }
        return;
      }

      const total = plan.totalParts;
      const ready = new Set(plan.readyParts ?? []);

      for (let index = 0; index < total; index += 1) {
        // The plan lists what already exists, so a resume skips those parts
        // and never asks the provider for them again.
        if (ready.has(index)) {
          continue;
        }

        setProgress(`Narrating part ${index + 1} of ${total} — this is the slow bit`);

        try {
          await postJson<PartResponse>(`/api/train/${trainingId}/narration/part`, {
            index,
          });
        } catch (partError) {
          const detail =
            partError instanceof Error ? partError.message : "the part failed";
          setFailedPart({ index, total });
          throw new Error(
            `Part ${index + 1} of ${total} didn't finish: ${detail} ` +
              `Nothing was charged — Resume picks up from part ${index + 1}.`,
          );
        }
      }

      setProgress(
        total > 1
          ? "Joining the parts into one audio file…"
          : "Finishing the audio…",
      );

      const final = await postJson<FinalizeResponse>(
        `/api/train/${trainingId}/narration/finalize`,
      );

      if (!final.audioUrl) {
        throw new Error("The audio finished but no playback link was returned.");
      }

      setAudioUrl(final.audioUrl);
      setProgress("");
      // Re-render the server page so the audio panel (player + download)
      // replaces this action.
      router.refresh();
    } catch (narrationError) {
      setProgress("");
      setError(
        narrationError instanceof Error
          ? narrationError.message
          : "Could not add narration.",
      );
    } finally {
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
          ? progress || "Narrating… this can take a minute"
          : alreadyNarrated
            ? "Already narrated"
            : (label ?? `Narrate this lecture — 1 credit (${credits} left)`)}
      </button>

      {narrating && progress && (
        <p role="status" aria-live="polite" style={{ color: "#4a544a", fontSize: 14, margin: "10px 0 0" }}>
          {progress}
        </p>
      )}

      {alreadyNarrated && !audioUrl && (
        <p role="status" style={{ color: "#4a544a", fontSize: 14, margin: "10px 0 0" }}>
          Already narrated — no credit is needed.
        </p>
      )}

      {error && (
        <div style={{ margin: "10px 0 0" }}>
          <p role="alert" style={{ color: "#a3311f", fontSize: 14, margin: 0 }}>
            {error}
          </p>
          <button
            type="button"
            onClick={addNarration}
            style={{
              background: "transparent",
              border: "1px solid #a3311f",
              borderRadius: 8,
              color: "#a3311f",
              cursor: "pointer",
              fontSize: 14,
              fontWeight: 600,
              marginTop: 8,
              padding: "7px 14px",
            }}
          >
            {failedPart
              ? `Resume from part ${failedPart.index + 1} of ${failedPart.total}`
              : "Resume narration"}
          </button>
        </div>
      )}

      {audioUrl && (
        <div style={{ margin: "14px 0 0" }}>
          <audio controls preload="metadata" src={audioUrl} style={{ width: "100%" }}>
            Your browser does not support audio playback.
          </audio>
          <p style={{ margin: "8px 0 0" }}>
            <a download="jaydi-training.mp3" href={audioUrl} style={{ textDecoration: "underline" }}>
              Download audio
            </a>
          </p>
        </div>
      )}
    </div>
  );
}
