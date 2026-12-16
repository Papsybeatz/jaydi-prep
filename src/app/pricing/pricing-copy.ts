/**
 * The pricing page's words, in one testable place.
 *
 * With Stripe unconfigured the page must read as a finished free product, not
 * as a deployment missing a variable: the developer notice disappears, the
 * purchase buttons are not rendered, and one calm line explains that narrated
 * audio is still to come. Prices and tiers stay visible so the value of the
 * product is still communicated.
 *
 * Kept as plain data so the branch can be asserted without a DOM.
 */

export const FREE_FOREVER_BULLETS = [
  "Upload a resume and paste any job description.",
  "A full written lecture for that specific role: understanding the role, resume versus role, skill gaps, how to think and speak in the role, interview strategy, and embodiment exercises.",
  "Unlimited trainings, saved to your private history.",
  "A free 3-minute audio preview of any lecture — the real narration, not a robot voice.",
] as const;

export const FREE_FOREVER_FOOTNOTE =
  "No card, no trial clock. The document is yours whether or not you ever buy anything.";

export const PASSES_INTRO =
  "One payment. Credits land on your account and never expire.";

/** Shown in the Passes section while there is no way to pay. */
export const PASSES_COMING_SOON_LINE =
  "Narrated audio is coming soon. The full written lecture is free today.";

export const CHECKOUT_NOTE =
  "Checkout is handled by Stripe. Credits are added to your account as soon as payment is confirmed.";

export const WHY_FREE_HEADING = "Why the written lecture is free";

export const WHY_FREE_PARAGRAPHS = [
  "A chat window will give you something similar. Jaydi gives you the structured lecture — for free. Genuinely, not as a teaser.",
  "What a chat window cannot do is give you a finished narration — the tailor-made lecture you can play on repeat until the interview, offline, without scrolling. That is the thing worth paying for, and it is the only thing you are paying for.",
] as const;

export const PRICING_TITLE = "Pricing";
export const PRICING_SUBTITLE = "Pay once. No subscription, nothing renews.";
export const PRICING_INTRO =
  "The written lecture is free and always will be. A pass adds the narrated version — the one you can play in the car on the way to the interview.";

export const PRICING_DESCRIPTION =
  "The written interview lecture is free. A one-time pass adds narrated audio you can download and play in the car.";

export type PricingCopy = {
  freeForeverBullets: readonly string[];
  freeForeverFootnote: string;
  passesIntro: string;
  /** The one line rendered under the tier cards. */
  passesNote: string;
  /** Whether the per-card "Choose …" purchase buttons render at all. */
  showPurchaseButtons: boolean;
  whyFreeHeading: string;
  whyFreeParagraphs: readonly string[];
};

export function getPricingCopy({
  paymentsReady,
}: {
  paymentsReady: boolean;
}): PricingCopy {
  return {
    freeForeverBullets: FREE_FOREVER_BULLETS,
    freeForeverFootnote: FREE_FOREVER_FOOTNOTE,
    passesIntro: PASSES_INTRO,
    passesNote: paymentsReady ? CHECKOUT_NOTE : PASSES_COMING_SOON_LINE,
    showPurchaseButtons: paymentsReady,
    whyFreeHeading: WHY_FREE_HEADING,
    whyFreeParagraphs: WHY_FREE_PARAGRAPHS,
  };
}

export function tierCtaLabel(name: string, isLastPurchased = false): string {
  return isLastPurchased ? "Buy again" : `Choose ${name}`;
}
