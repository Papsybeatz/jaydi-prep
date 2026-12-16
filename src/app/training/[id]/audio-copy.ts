import {
  DEFAULT_TIER,
  buyAgainLabel,
  findTier,
  formatPrice,
  narrationLabel,
} from "../../../lib/billing/config";

/**
 * What the audio panel on /training/[id] should say.
 *
 * With Stripe unconfigured there is no way to buy anything, so the panel must
 * not offer a purchase (and must not mention credits when the account has
 * none). The teaser player and the device-voice fallback stay exactly as they
 * are — they are the free product, not an upsell.
 *
 * Plain data so the payments-off branch is testable without a DOM.
 */

export const NARRATION_COMING_SOON_LINE =
  "Narration is coming soon — your lecture is free to read, and the preview above is the real voice.";

export type AudioPanelVariant = "narrate" | "buy" | "comingSoon";

export type AudioPanelModel = {
  variant: AudioPanelVariant;
  heading: string;
  body: string;
  /** The per-card purchase button renders only for the paid "buy" branch. */
  showPurchaseCta: boolean;
  showCreditCount: boolean;
  purchaseLabel: string | null;
  purchasePassId: string | null;
};

export function getAudioPanelModel({
  paymentsReady,
  credits,
  lastTierId = null,
}: {
  paymentsReady: boolean;
  credits: number;
  lastTierId?: string | null;
}): AudioPanelModel {
  if (credits > 0) {
    return {
      variant: "narrate",
      heading: "Add audio to this lecture",
      body: `You have ${narrationLabel(credits)} left. Using one narrates this lecture in full — downloadable, and playable in the car.`,
      showPurchaseCta: false,
      showCreditCount: true,
      purchaseLabel: null,
      purchasePassId: null,
    };
  }

  const heading = "Listen on the way there";
  const lastTier = findTier(lastTierId);
  const purchaseTier = lastTier ?? DEFAULT_TIER;
  const purchaseLabel = lastTier
    ? buyAgainLabel(lastTier)
    : `Unlock ${narrationLabel(DEFAULT_TIER.credits)} — ${formatPrice(DEFAULT_TIER.priceCents)}`;

  if (!paymentsReady) {
    return {
      variant: "comingSoon",
      heading,
      body: NARRATION_COMING_SOON_LINE,
      showPurchaseCta: false,
      showCreditCount: false,
      purchaseLabel: null,
      purchasePassId: null,
    };
  }

  return {
    variant: "buy",
    heading,
    body: "Your written lecture is free and always will be. A pass adds the narrated version — read aloud and downloadable, so you can play it in the car instead of at your desk.",
    showPurchaseCta: true,
    showCreditCount: false,
    purchaseLabel,
    purchasePassId: purchaseTier.id,
  };
}
