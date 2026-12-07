"use client";

import { useEffect } from "react";
import { trackEvent } from "@/lib/analytics/client";

/** Records the purchase-complete side of the teaser funnel, once per visit. */
export default function PurchaseComplete() {
  useEffect(() => {
    trackEvent("purchase_complete");
  }, []);

  return null;
}
