"use client";

import Link from "next/link";
import NarrationAction from "@/app/training/[id]/narration-action";
import TeaserPlayer from "@/app/training/[id]/teaser-player";
import PurchaseButton from "@/app/pricing/purchase-button";
import {
  DEFAULT_TIER,
  FREE_AUDIO_PREVIEW_CHARS,
  formatPrice,
  narrationLabel,
} from "@/lib/billing/config";

function previewText(text: string): string {
  if (text.length <= FREE_AUDIO_PREVIEW_CHARS) {
    return text;
  }
  const slice = text.slice(0, FREE_AUDIO_PREVIEW_CHARS);
  const boundary = slice.lastIndexOf(" ");
  return `${(boundary > 0 ? slice.slice(0, boundary) : slice).trim()}…`;
}

const card = {
  border: "1px solid #e0e5de",
  borderRadius: 12,
  marginBottom: 32,
  padding: "20px 22px",
} as const;

const eyebrow = {
  color: "#6b5a33",
  fontSize: 14,
  fontWeight: 600,
  letterSpacing: "0.06em",
  margin: "0 0 6px",
  textTransform: "uppercase",
} as const;

export default function AudioLocked({
  trainingId,
  lectureText,
  credits,
}: {
  trainingId: string;
  lectureText: string;
  credits: number;
}) {
  const hasCredits = credits > 0;

  return (
    <section aria-label="Audio narration" style={card}>
      <p style={eyebrow}>Audio narration</p>

      {hasCredits ? (
        <>
          <h2 style={{ fontSize: 20, margin: "0 0 8px" }}>
            Add audio to this lecture
          </h2>
          <p style={{ color: "#4a544a", margin: "0 0 16px" }}>
            You have {narrationLabel(credits)} left. Using one narrates this
            lecture in full — downloadable, and playable in the car.
          </p>

          <TeaserPlayer
            trainingId={trainingId}
            fallbackText={previewText(lectureText)}
            label="Play a 3-minute preview"
            note="The first few minutes of the real narration, in the same voice as the full audio — before you spend a credit."
          />

          <div style={{ marginTop: 18 }}>
            <NarrationAction trainingId={trainingId} credits={credits} />
          </div>

          <p style={{ color: "#586158", fontSize: 14, margin: "12px 0 0" }}>
            If narration fails, your credit is returned automatically.
          </p>
        </>
      ) : (
        <>
          <h2 style={{ fontSize: 20, margin: "0 0 8px" }}>
            Listen on the way there
          </h2>
          <p style={{ color: "#4a544a", margin: "0 0 16px" }}>
            Your written lecture is free and always will be. A pass adds the
            narrated version — read aloud and downloadable, so you can play it
            in the car instead of at your desk.
          </p>

          <TeaserPlayer
            trainingId={trainingId}
            fallbackText={previewText(lectureText)}
            label="Play a 3-minute preview"
            note="The first few minutes of the real narration, in the same voice as the full audio."
          />

          <div style={{ marginTop: 18 }}>
            <PurchaseButton
              passId={DEFAULT_TIER.id}
              label={`Unlock ${narrationLabel(DEFAULT_TIER.credits)} — ${formatPrice(DEFAULT_TIER.priceCents)}`}
            />
          </div>

          <p style={{ color: "#586158", fontSize: 14, margin: "12px 0 0" }}>
            One-time purchase. Credits never expire.{" "}
            <Link href="/pricing" style={{ textDecoration: "underline" }}>
              Other options
            </Link>
          </p>
        </>
      )}
    </section>
  );
}
