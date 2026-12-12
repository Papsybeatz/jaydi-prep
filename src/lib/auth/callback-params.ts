import { safeNextPath } from "./safe-next-path";

/**
 * Supabase email OTP types accepted by `verifyOtp`.
 * See https://supabase.com/docs/reference/javascript/auth-verifyotp
 */
export const CALLBACK_OTP_TYPES = [
  "signup",
  "email",
  "recovery",
  "invite",
  "magiclink",
  "email_change",
] as const;

export type CallbackOtpType = (typeof CALLBACK_OTP_TYPES)[number];

export type CallbackFailureReason =
  | "expired_or_used"
  | "invalid_token"
  | "code_verifier_missing"
  | "provider_error"
  | "unknown";

export type CallbackDecision =
  | {
      flow: "token_hash";
      tokenHash: string;
      otpType: CallbackOtpType;
      next: string;
    }
  | {
      flow: "code";
      code: string;
      next: string;
    }
  | {
      flow: "error";
      reason: CallbackFailureReason;
      description: string | null;
      next: string;
    };

type SearchParamsLike = {
  get(name: string): string | null;
};

function nonEmpty(value: string | null): string | null {
  return value && value.trim().length > 0 ? value : null;
}

export function isCallbackOtpType(value: string | null): value is CallbackOtpType {
  return (
    typeof value === "string" &&
    (CALLBACK_OTP_TYPES as readonly string[]).includes(value)
  );
}

/**
 * Decides which Supabase confirmation flow a callback URL is asking for.
 *
 * Preference order:
 *   1. `token_hash` + `type` — verified server-side, no cookie coupling, so it
 *      works on any device/browser (primary path).
 *   2. `code` — the PKCE exchange flow, kept as a fallback for clients that
 *      still redirect with a code.
 *   3. `error` / `error_description` — Supabase (or the identity provider)
 *      already rejected the link; preserve the description for logging.
 */
export function parseCallbackParams(searchParams: SearchParamsLike): CallbackDecision {
  const next = safeNextPath(searchParams.get("next"));
  const tokenHash = nonEmpty(searchParams.get("token_hash"));
  const type = searchParams.get("type");
  const code = nonEmpty(searchParams.get("code"));
  const error = nonEmpty(searchParams.get("error"));
  const errorDescription = nonEmpty(searchParams.get("error_description"));

  if (tokenHash) {
    if (!isCallbackOtpType(type)) {
      return {
        flow: "error",
        reason: "invalid_token",
        description: type
          ? `Unsupported email confirmation type: ${type}`
          : "Missing email confirmation type",
        next,
      };
    }

    return { flow: "token_hash", tokenHash, otpType: type, next };
  }

  if (code) {
    return { flow: "code", code, next };
  }

  if (error || errorDescription) {
    return {
      flow: "error",
      reason: "provider_error",
      description: errorDescription ?? error,
      next,
    };
  }

  return {
    flow: "error",
    reason: "unknown",
    description: "Callback request carried neither token_hash, code, nor error params",
    next,
  };
}

type SupabaseErrorLike = {
  code?: string | null;
  status?: number | null;
  message?: string | null;
  name?: string | null;
};

/**
 * Maps a Supabase auth error onto a short machine-readable reason that the
 * /auth page can turn into a useful message. Defaults to `unknown`.
 */
export function mapAuthErrorToReason(
  error: SupabaseErrorLike | null | undefined,
): CallbackFailureReason {
  if (!error) return "unknown";

  const code = (error.code ?? "").toLowerCase();
  const name = (error.name ?? "").toLowerCase();
  const message = (error.message ?? "").toLowerCase();
  const haystack = `${code} ${name} ${message}`;

  if (
    code === "otp_expired" ||
    /expired|already been used|already used|has been consumed|token has expired/.test(
      haystack,
    )
  ) {
    return "expired_or_used";
  }

  if (
    code === "pkce_code_verifier_not_found" ||
    /code[_\s-]?verifier|flow state|pkce/.test(haystack)
  ) {
    return "code_verifier_missing";
  }

  if (
    typeof error.status === "number" &&
    error.status >= 500 &&
    error.status <= 599
  ) {
    return "provider_error";
  }

  if (
    code === "unexpected_failure" ||
    code === "provider_error" ||
    /provider|upstream|bad gateway|service unavailable/.test(haystack)
  ) {
    return "provider_error";
  }

  if (
    code === "invalid_token" ||
    code === "token_not_found" ||
    code === "otp_disabled" ||
    code === "invalid_grant" ||
    code === "bad_jwt" ||
    /invalid[_\s-]?token|token[_\s-]?not[_\s-]?found|invalid jwt|invalid claim/.test(
      haystack,
    )
  ) {
    return "invalid_token";
  }

  return "unknown";
}

const GENERIC_CONFIRMATION_MESSAGE =
  "We couldn’t confirm that link. Please try signing in or creating your account again.";

/**
 * Copy shown on /auth when `error=confirmation`. Unknown/absent reasons keep
 * the generic message so new failure modes never render an empty banner.
 */
export function confirmationErrorMessage(reason: string | null | undefined): string {
  switch (reason) {
    case "expired_or_used":
      return "That confirmation link has already been used or has expired. Sign in, or request a new link.";
    case "code_verifier_missing":
      return "This link was opened in a different browser. Open it in the browser where you signed up, or request a new link.";
    case "invalid_token":
      return "That link is not valid. Request a new one.";
    default:
      return GENERIC_CONFIRMATION_MESSAGE;
  }
}

/**
 * Never log a full token_hash. Returns a short, non-reversible fingerprint
 * (length + leading characters) that is enough to correlate log lines.
 */
export function describeTokenHash(tokenHash: string | null | undefined): string | null {
  if (!tokenHash) return null;
  const prefix = tokenHash.slice(0, 6);
  return `${prefix}…(len=${tokenHash.length})`;
}
