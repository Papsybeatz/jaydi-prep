"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { MAX_LECTURE_CHARS } from "@/lib/trainings/lectureEdit";

/**
 * Hand-edit a lecture. Saving is one database write: no model or speech call
 * happens here, which is why the panel says so out loud. Narration is never
 * regenerated automatically — the audio panel offers that separately, for one
 * credit, if the existing audio is now stale.
 */
export default function EditLecture({
  trainingId,
  lectureText,
}: {
  trainingId: string;
  lectureText: string;
}) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(lectureText);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const trimmed = draft.trim();
  const tooLong = draft.length > MAX_LECTURE_CHARS;
  const unchanged = trimmed === lectureText.trim();
  const canSave = !saving && trimmed.length > 0 && !tooLong && !unchanged;

  async function save() {
    setSaving(true);
    setError("");
    try {
      const response = await fetch(`/api/train/${trainingId}/lecture`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ lectureText: draft }),
      });
      const raw = await response.text();
      let result: { ok?: boolean; error?: string } = {};
      try {
        result = JSON.parse(raw) as { ok?: boolean; error?: string };
      } catch {
        throw new Error(`the server returned an unreadable response (HTTP ${response.status})`);
      }
      if (!response.ok || !result.ok) {
        throw new Error(result.error || `the save failed (HTTP ${response.status})`);
      }
      setEditing(false);
      // Reload the server page so the saved text and any new stale-audio
      // notice are rendered from the database, not from this component.
      router.refresh();
    } catch (saveError) {
      setError(
        saveError instanceof Error ? saveError.message : "Could not save your edit.",
      );
      setSaving(false);
    }
  }

  if (!editing) {
    return (
      <div style={{ margin: "0 0 22px" }}>
        <button
          type="button"
          onClick={() => {
            setDraft(lectureText);
            setError("");
            setEditing(true);
          }}
          style={{
            minHeight: 40,
            padding: "0 15px",
            border: "1px solid #c9d1c6",
            borderRadius: 9,
            background: "#ffffff",
            color: "#1f2a1f",
            cursor: "pointer",
            font: "inherit",
            fontSize: 15,
            fontWeight: 600,
          }}
        >
          Edit lecture
        </button>
        <p style={{ margin: "8px 0 0", color: "#586158", fontSize: 14 }}>
          Editing is free. Narration isn&apos;t regenerated automatically.
        </p>
      </div>
    );
  }

  return (
    <section
      aria-label="Edit lecture"
      style={{
        margin: "0 0 26px",
        padding: "18px 20px",
        border: "1px solid #e0e5de",
        borderRadius: 12,
        background: "#fafbf8",
      }}
    >
      <h2 style={{ margin: "0 0 6px", fontSize: 19 }}>Edit this lecture</h2>
      <p style={{ margin: "0 0 12px", color: "#586158", lineHeight: 1.6 }}>
        Editing is free and saves your text exactly as written — no credit is
        used and no API call is made. Narration is not regenerated
        automatically; if you already have audio, you&apos;ll be offered a
        one-credit update afterwards.
      </p>

      <textarea
        value={draft}
        onChange={(event) => setDraft(event.target.value)}
        rows={20}
        spellCheck
        aria-label="Lecture text"
        style={{
          width: "100%",
          boxSizing: "border-box",
          padding: "12px 14px",
          border: "1px solid #d7ddd4",
          borderRadius: 10,
          background: "#ffffff",
          color: "#1f2a1f",
          font: "inherit",
          fontSize: 16,
          lineHeight: 1.6,
          resize: "vertical",
        }}
      />

      <p
        style={{
          margin: "6px 0 0",
          color: tooLong ? "#a3311f" : "#586158",
          fontSize: 13,
        }}
      >
        {draft.length.toLocaleString("en-US")} /{" "}
        {MAX_LECTURE_CHARS.toLocaleString("en-US")} characters
        {tooLong ? " — shorten it to save." : ""}
      </p>

      {error && (
        <p role="alert" style={{ margin: "10px 0 0", color: "#a3311f" }}>
          {error}
        </p>
      )}

      <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginTop: 14 }}>
        <button
          type="button"
          onClick={save}
          disabled={!canSave}
          style={{
            minHeight: 42,
            padding: "0 18px",
            border: 0,
            borderRadius: 9,
            background: "#8b2333",
            color: "#fff",
            cursor: canSave ? "pointer" : "default",
            font: "inherit",
            fontSize: 15,
            fontWeight: 650,
            opacity: canSave ? 1 : 0.55,
          }}
        >
          {saving ? "Saving…" : "Save lecture"}
        </button>
        <button
          type="button"
          onClick={() => {
            setDraft(lectureText);
            setError("");
            setEditing(false);
          }}
          disabled={saving}
          style={{
            minHeight: 42,
            padding: "0 16px",
            border: "1px solid #c9d1c6",
            borderRadius: 9,
            background: "transparent",
            color: "#1f2a1f",
            cursor: saving ? "default" : "pointer",
            font: "inherit",
            fontSize: 15,
            fontWeight: 600,
          }}
        >
          Cancel
        </button>
      </div>
    </section>
  );
}
