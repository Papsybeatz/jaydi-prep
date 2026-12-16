"use client";

import { useEffect, useRef } from "react";
import PurchaseButton from "@/app/pricing/purchase-button";
import { getBottomPromptContent } from "@/app/training/[id]/bottom-prompt-copy";
import NarrationAction from "@/app/training/[id]/narration-action";
import { trackEvent } from "@/lib/analytics/client";
import { DEFAULT_TIER } from "@/lib/billing/config";

/**
 * A quieter second purchase prompt after the lecture body. Same purchase
 * action as the top panel, lighter chrome, and it disappears entirely once the
 * training is narrated. With a credit in hand it offers the narration action
 * instead of a sale.
 */
export default function BottomPrompt({
  trainingId,
  credits,
  hasAudio,
  hasLecture = true,
  paymentsReady = true,
  lastTierId = null,
}: {
  trainingId: string;
  credits: number;
  hasAudio: boolean;
  hasLecture?: boolean;
  paymentsReady?: boolean;
  lastTierId?: string | null;
}) {
  const containerRef = useRef<HTMLElement | null>(null);
  const reportedView = useRef(false);

  useEffect(() => {
    if (hasAudio || !hasLecture) {
      return;
    }
    const node = containerRef.current;
    if (!node) {
      return;
    }

    const report = () => {
      if (reportedView.current) {
        return;
      }
      reportedView.current = true;
      trackEvent("buy_prompt_view", { trainingId });
    };

    if (typeof IntersectionObserver === "undefined") {
      report();
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          report();
          observer.disconnect();
        }
      },
      { threshold: 0.4 },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [hasAudio, hasLecture, trainingId]);

  const content = getBottomPromptContent({
    hasAudio,
    hasLecture,
    credits,
    paymentsReady,
    lastTierId,
  });
  if (!content) {
    return null;
  }

  return (
    <section
      ref={containerRef}
      aria-label="Audio narration"
      style={{
        border: "1px solid #e0e5de",
        borderRadius: 12,
        margin: "32px 0 8px",
        maxWidth: 640,
        padding: "18px 20px",
      }}
    >
      <p
        style={{
          color: "#6b5a33",
          fontSize: 11.5,
          fontWeight: 700,
          letterSpacing: "0.12em",
          margin: "0 0 6px",
          textTransform: "uppercase",
        }}
      >
        Optional
      </p>
      <h2 style={{ fontSize: 19, margin: "0 0 6px" }}>{content.heading}</h2>
      <p style={{ color: "#4a544a", margin: "0 0 14px", maxWidth: "58ch" }}>
        {content.body}
      </p>

      {content.variant === "narrate" ? (
        <NarrationAction
          trainingId={trainingId}
          credits={credits}
          variant="quiet"
          label={content.cta}
        />
      ) : content.variant === "buy" ? (
        <PurchaseButton
          passId={content.passId ?? DEFAULT_TIER.id}
          label={content.cta}
          onClick={() => trackEvent("buy_prompt_click", { trainingId })}
        />
      ) : null}

      {content.variant !== "comingSoon" && (
        <p style={{ color: "#586158", fontSize: 14, margin: "12px 0 0" }}>
          <a href="/pricing" style={{ textDecoration: "underline" }}>
            Other passes
          </a>
        </p>
      )}
    </section>
  );
}
