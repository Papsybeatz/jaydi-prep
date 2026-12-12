import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { createCallbackCookieAdapter } from "@/lib/auth/callback-cookies";
import {
  describeTokenHash,
  mapAuthErrorToReason,
  parseCallbackParams,
  type CallbackFailureReason,
} from "@/lib/auth/callback-params";
import { getSupabaseConfig } from "@/lib/supabase/config";
import type { Database } from "@/lib/supabase/database.types";

export async function GET(request: NextRequest) {
  const requestUrl = new URL(request.url);
  const decision = parseCallbackParams(requestUrl.searchParams);

  const fail = (
    flow: "token_hash" | "code" | "error",
    reason: CallbackFailureReason,
    details: Record<string, unknown>,
  ) => {
    console.error("[auth/callback] Supabase email confirmation failed", {
      flow,
      reason,
      ...details,
    });

    const failureUrl = new URL("/auth", request.url);
    failureUrl.searchParams.set("error", "confirmation");
    failureUrl.searchParams.set("reason", reason);
    if (decision.next !== "/") {
      failureUrl.searchParams.set("next", decision.next);
    }

    return NextResponse.redirect(failureUrl);
  };

  if (decision.flow === "error") {
    return fail("error", decision.reason, {
      description: decision.description,
      tokenHash: null,
    });
  }

  const flow = decision.flow;
  const tokenHashFingerprint =
    decision.flow === "token_hash"
      ? describeTokenHash(decision.tokenHash)
      : null;

  // The redirect target is also the response that receives the session cookies.
  const response = NextResponse.redirect(new URL(decision.next, request.url));

  try {
    const { url, anonKey } = getSupabaseConfig();
    const supabase = createServerClient<Database>(url, anonKey, {
      cookies: createCallbackCookieAdapter(request.cookies, response.cookies),
    });

    const { error } =
      decision.flow === "token_hash"
        ? await supabase.auth.verifyOtp({
            token_hash: decision.tokenHash,
            type: decision.otpType,
          })
        : await supabase.auth.exchangeCodeForSession(decision.code);

    if (error) {
      return fail(flow, mapAuthErrorToReason(error), {
        supabaseCode: error.code ?? null,
        supabaseStatus: error.status ?? null,
        supabaseMessage: error.message ?? null,
        otpType: decision.flow === "token_hash" ? decision.otpType : null,
        tokenHash: tokenHashFingerprint,
      });
    }

    return response;
  } catch (cause) {
    const error = cause instanceof Error ? cause : null;

    return fail(flow, mapAuthErrorToReason(error), {
      supabaseCode: null,
      supabaseStatus: null,
      supabaseMessage: error?.message ?? String(cause),
      otpType: decision.flow === "token_hash" ? decision.otpType : null,
      tokenHash: tokenHashFingerprint,
      thrown: true,
    });
  }
}
