import {
  DEFAULT_TIER,
  formatPrice,
  narrationLabel,
} from "../../../lib/billing/config";

/**
 * The closing prompt is deliberately specific: the reader has just finished
 * the free lecture and is about to leave, so it offers the one thing the
 * document cannot do rather than repeating the full sales panel.
 *
 * Kept as plain data so the render decision is testable without a DOM.
 */
export type BottomPromptContent = {
  variant: "buy" | "narrate";
  heading: string;
  body: string;
  cta: string;
};

export function getBottomPromptContent({
  hasAudio,
  hasLecture,
  credits,
}: {
  hasAudio: boolean;
  hasLecture: boolean;
  credits: number;
}): BottomPromptContent | null {
  if (hasAudio || !hasLecture) {
    return null;
  }

  const heading = "Hear this on the way there";
  const body =
    "This lecture, narrated — about 20 minutes, downloadable, plays offline.";

  if (credits > 0) {
    return {
      variant: "narrate",
      heading,
      body,
      cta: `Narrate this lecture — 1 credit (${credits} left)`,
    };
  }

  return {
    variant: "buy",
    heading,
    body,
    cta: `Unlock ${narrationLabel(DEFAULT_TIER.credits)} — ${formatPrice(DEFAULT_TIER.priceCents)}`,
  };
}
