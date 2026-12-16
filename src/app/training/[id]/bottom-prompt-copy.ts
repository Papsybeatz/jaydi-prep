import {
  DEFAULT_TIER,
  buyAgainLabel,
  findTier,
  formatPrice,
  narrationLabel,
} from "../../../lib/billing/config";
import { NARRATION_COMING_SOON_LINE } from "./audio-copy";

/**
 * The closing prompt is deliberately specific: the reader has just finished
 * the free lecture and is about to leave, so it offers the one thing the
 * document cannot do rather than repeating the full sales panel.
 *
 * Kept as plain data so the render decision is testable without a DOM.
 *
 * `paymentsReady` defaults to true so existing paid call sites keep today's
 * behaviour; the training page passes the real flag so a deployment without
 * Stripe shows the coming-soon line instead of a purchase prompt.
 */
export type BottomPromptVariant = "buy" | "narrate" | "comingSoon";

export type BottomPromptContent = {
  variant: BottomPromptVariant;
  heading: string;
  body: string;
  /** Empty for the coming-soon variant, which renders no action. */
  cta: string;
  /** Tier the purchase action should check out; null when there is no action. */
  passId: string | null;
};

export function getBottomPromptContent({
  hasAudio,
  hasLecture,
  credits,
  paymentsReady = true,
  lastTierId = null,
}: {
  hasAudio: boolean;
  hasLecture: boolean;
  credits: number;
  paymentsReady?: boolean;
  lastTierId?: string | null;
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
      passId: null,
    };
  }

  if (!paymentsReady) {
    return {
      variant: "comingSoon",
      heading,
      body: NARRATION_COMING_SOON_LINE,
      cta: "",
      passId: null,
    };
  }

  const lastTier = findTier(lastTierId);
  if (lastTier) {
    return {
      variant: "buy",
      heading,
      body,
      cta: buyAgainLabel(lastTier),
      passId: lastTier.id,
    };
  }

  return {
    variant: "buy",
    heading,
    body,
    cta: `Unlock ${narrationLabel(DEFAULT_TIER.credits)} — ${formatPrice(DEFAULT_TIER.priceCents)}`,
    passId: DEFAULT_TIER.id,
  };
}
