import type { Metadata } from "next";
import Link from "next/link";
import {
  DEFAULT_TIER,
  PASS_TIERS,
  formatPrice,
  lastPurchasedTier,
  narrationLabel,
  pricePerNarration,
} from "@/lib/billing/config";
import { isPaymentsConfigured } from "@/lib/billing/stripe";
import { getAudioCredits, listPurchases } from "@/lib/db/purchases";
import styles from "@/app/legal.module.css";
import PurchaseButton from "./purchase-button";
import {
  PRICING_DESCRIPTION,
  PRICING_INTRO,
  PRICING_SUBTITLE,
  PRICING_TITLE,
  getPricingCopy,
  tierCtaLabel,
} from "./pricing-copy";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Pricing — Jaydi",
  description: PRICING_DESCRIPTION,
};

async function remainingCredits(): Promise<number | null> {
  try {
    return await getAudioCredits();
  } catch {
    return null;
  }
}

async function lastTierIdForUser(): Promise<string | null> {
  try {
    const purchases = await listPurchases();
    return lastPurchasedTier(purchases)?.id ?? null;
  } catch {
    return null;
  }
}

const card: React.CSSProperties = {
  border: "1px solid #e0e5de",
  borderRadius: 14,
  display: "flex",
  flexDirection: "column",
  padding: "22px 20px",
};

export default async function PricingPage() {
  const credits = await remainingCredits();
  const lastTierId = await lastTierIdForUser();
  const paymentsReady = isPaymentsConfigured();
  const copy = getPricingCopy({ paymentsReady });

  return (
    <main className={styles.page} style={{ maxWidth: 920 }}>
      <Link className={styles.back} href="/">
        ← Back to Jaydi
      </Link>

      <h1 className={styles.title}>{PRICING_TITLE}</h1>
      <p className={styles.updated}>{PRICING_SUBTITLE}</p>
      <p className={styles.intro}>{PRICING_INTRO}</p>

      {credits !== null && credits > 0 && (
        <div className={styles.note}>
          You have <b>{narrationLabel(credits)}</b> available on this account.
        </div>
      )}

      <section className={styles.section}>
        <h2>Free, forever</h2>
        <ul>
          {copy.freeForeverBullets.map((bullet) => (
            <li key={bullet}>{bullet}</li>
          ))}
        </ul>
        <p>{copy.freeForeverFootnote}</p>
      </section>

      <section className={styles.section}>
        <h2>Passes</h2>
        <p style={{ marginBottom: 20 }}>{copy.passesIntro}</p>

        <div
          style={{
            display: "grid",
            gap: 14,
            gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))",
          }}
        >
          {PASS_TIERS.map((tier) => {
            const featured = tier.highlighted;
            const isLastPurchased = tier.id === lastTierId;
            return (
              <div
                key={tier.id}
                style={{
                  ...card,
                  background: featured ? "#f6f8f5" : "#fff",
                  border: featured ? "2px solid #1f2a1f" : card.border,
                  boxShadow: featured ? "0 6px 20px rgba(31,42,31,0.08)" : undefined,
                }}
              >
                {featured && (
                  <span
                    style={{
                      alignSelf: "flex-start",
                      background: "#1f2a1f",
                      borderRadius: 999,
                      color: "#fff",
                      fontSize: 11,
                      fontWeight: 700,
                      letterSpacing: "0.08em",
                      marginBottom: 12,
                      padding: "5px 10px",
                      textTransform: "uppercase",
                    }}
                  >
                    Most chosen
                  </span>
                )}

                <h3 style={{ fontSize: 17, margin: "0 0 4px" }}>{tier.name}</h3>
                <p style={{ color: "#586158", fontSize: 14, margin: "0 0 14px" }}>
                  {narrationLabel(tier.credits)}
                </p>

                <p style={{ fontSize: 32, fontWeight: 700, margin: "0 0 2px" }}>
                  {formatPrice(tier.priceCents)}
                </p>
                <p style={{ color: "#586158", fontSize: 13, margin: "0 0 14px" }}>
                  {tier.credits > 1
                    ? `${pricePerNarration(tier)} per narration`
                    : "one-time"}
                </p>

                <p style={{ color: "#4a544a", fontSize: 14, margin: "0 0 18px" }}>
                  {tier.tagline}
                </p>

                {copy.showPurchaseButtons && (
                  <div style={{ marginTop: "auto" }}>
                    {isLastPurchased && (
                      <p
                        style={{
                          color: "#586158",
                          fontSize: 13,
                          margin: "0 0 8px",
                        }}
                      >
                        You bought this before
                      </p>
                    )}
                    <PurchaseButton
                      passId={tier.id}
                      label={tierCtaLabel(tier.name, isLastPurchased)}
                      variant={featured ? "primary" : "quiet"}
                    />
                  </div>
                )}
              </div>
            );
          })}
        </div>

        <p style={{ color: "#586158", fontSize: 14, marginTop: 16 }}>
          {copy.passesNote}
        </p>
      </section>

      <section className={styles.section}>
        <h2>What that price is measured against</h2>
        <p>
          Preparation has a market rate. A pass is priced to be an obvious
          rounding error next to it.
        </p>
        <table className={styles.table}>
          <thead>
            <tr>
              <th>What you would otherwise buy</th>
              <th>Typical price</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>One hour with a career coach</td>
              <td>$100–$200</td>
            </tr>
            <tr>
              <td>One mock interview with an ex-interviewer</td>
              <td>$125–$400 per session</td>
            </tr>
            <tr>
              <td>An AI interview tool subscription</td>
              <td>$25–$90 per month</td>
            </tr>
            <tr>
              <td>
                <b>A Jaydi pass</b>
              </td>
              <td>
                <b>{formatPrice(DEFAULT_TIER.priceCents)}, once</b>
              </td>
            </tr>
          </tbody>
        </table>
        <p style={{ color: "#586158", fontSize: 14 }}>
          Ranges reflect commonly published rates for coaching and mock
          interviews. Your own coach may charge differently.
        </p>
      </section>

      <section className={styles.section}>
        <h2>{copy.whyFreeHeading}</h2>
        {copy.whyFreeParagraphs.map((paragraph) => (
          <p key={paragraph}>{paragraph}</p>
        ))}
      </section>

      <section className={styles.section}>
        <h2>Why not a subscription</h2>
        <p>
          Interview prep is not a monthly habit. Most people need it once, or a
          handful of times, until they land the role — then they stop. A
          subscription would bill you for months you are not preparing. Passes
          match how the work actually happens.
        </p>
      </section>

      <section className={styles.section}>
        <h2>Questions</h2>
        <h3>Do credits expire?</h3>
        <p>No. They stay on your account until you use them.</p>
        <h3>Can I use one pass across different companies?</h3>
        <p>
          Yes. A narration is one training for one role, and you choose which.
        </p>
        <h3>What if narration fails?</h3>
        <p>
          The credit is returned automatically, so a provider outage never costs
          you a pass.
        </p>
        <h3>What if I run out?</h3>
        <p>
          Buy another pass when you need one. Nothing renews on its own, so there
          is nothing to cancel.
        </p>
        <h3>What happens to my written lectures?</h3>
        <p>
          They stay in your history and remain readable, whether or not you have
          a pass.
        </p>
      </section>

      <p className={styles.footerNote}>
        See our <Link href="/terms">Terms of Service</Link> and{" "}
        <Link href="/privacy">Privacy Policy</Link>.
      </p>
    </main>
  );
}
