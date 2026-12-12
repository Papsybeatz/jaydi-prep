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

/* ------------------------------------------------------------------ *
 * Password reset (/auth/reset-password)
 * ------------------------------------------------------------------ */

export type ResetPasswordArrival =
  | { mode: "verify"; tokenHash: string }
  | { mode: "session" }
  | { mode: "invalid"; reason: "invalid_token" | "expired_or_used" };

/**
 * Decides how /auth/reset-password was reached.
 *
 * Two supported arrival paths:
 *   1. `token_hash` + `type=recovery` — the Supabase recovery template points
 *      straight at this page, so the browser verifies the OTP itself.
 *   2. No token — /auth/callback already verified the OTP and redirected here
 *      with a recovery session in the cookies. The page only has to confirm a
 *      session exists.
 *
 * A token_hash with any other type (or a stale `error` param) can never become
 * a password form: recovering an account needs the recovery OTP type.
 */
export function parseResetPasswordArrival(
  searchParams: SearchParamsLike,
): ResetPasswordArrival {
  const tokenHash = nonEmpty(searchParams.get("token_hash"));
  const type = searchParams.get("type");
  const error = nonEmpty(searchParams.get("error"));
  const errorCode = (error ?? "").toLowerCase();

  if (tokenHash) {
    if (type !== "recovery") {
      return { mode: "invalid", reason: "invalid_token" };
    }
    return { mode: "verify", tokenHash };
  }

  // A token_hash that Supabase already rejected (or a bare error redirect)
  // must not fall through to the session probe: there is nothing to recover.
  if (error) {
    return {
      mode: "invalid",
      reason: /expired|otp|used|consum/.test(errorCode) ? "expired_or_used" : "invalid_token",
    };
  }

  return { mode: "session" };
}

export type NewPasswordValidation = {
  valid: boolean;
  /** `null` only when `valid` is true. Ready to render as-is. */
  message: string | null;
};

export const MIN_PASSWORD_LENGTH = 8;

/**
 * Client-side gate for the reset form. Passwords are literal: the value is
 * never trimmed, so leading/trailing spaces are preserved — but a value that is
 * only whitespace is still rejected rather than counted as 8 characters.
 */
export function validateNewPassword(
  password: string,
  confirmation: string,
): NewPasswordValidation {
  if (password.length === 0) {
    return { valid: false, message: "Enter a new password." };
  }

  if (password.trim().length === 0) {
    return { valid: false, message: "Your password can’t be only spaces." };
  }

  if (password.length < MIN_PASSWORD_LENGTH) {
    return {
      valid: false,
      message: `Use at least ${MIN_PASSWORD_LENGTH} characters.`,
    };
  }

  if (confirmation !== password) {
    return { valid: false, message: "Those passwords don’t match." };
  }

  return { valid: true, message: null };
}

type UpdateUserErrorLike = {
  code?: string | null;
  status?: number | null;
  message?: string | null;
  name?: string | null;
};

/**
 * Turns a `supabase.auth.updateUser` error into a sentence a person can act on.
 * Never surfaces a status code, a raw code, or a JSON parse failure.
 */
export function resetPasswordErrorMessage(
  error: UpdateUserErrorLike | null | undefined,
): string {
  const code = (error?.code ?? "").toLowerCase();
  const message = (error?.message ?? "").toLowerCase();
  const haystack = `${code} ${message} ${(error?.name ?? "").toLowerCase()}`;
  const status = typeof error?.status === "number" ? error.status : null;

  return (() => {
    if (
      code === "same_password" ||
      /same (as|password)|different from the old|new password should be different/.test(
        haystack,
      )
    ) {
      return "That’s your current password. Choose a different one.";
    }

    if (
      code === "weak_password" ||
      /weak|too short|at least 6|at least 8|password should|password is known to be|pwned/.test(
        haystack,
      )
    ) {
      return "That password is too weak. Use at least 8 characters and avoid common passwords.";
    }

    if (
      code === "over_request_rate_limit" ||
      code === "over_email_send_rate_limit" ||
      status === 429 ||
      /rate limit|too many requests|too many attempts/.test(haystack)
    ) {
      return "Too many attempts. Wait a moment, then try again.";
    }

    if (
      code === "session_not_found" ||
      code === "reauthentication_needed" ||
      code === "refresh_token_not_found" ||
      status === 401 ||
      /session|jwt|not authenticated|reauth/.test(haystack)
    ) {
      return "Your reset session has expired. Request a new link and try again.";
    }

    if (status !== null && status >= 500) {
      return "Our sign-in service is having trouble. Please try again in a moment.";
    }

    return "We couldn’t update your password. Please try again.";
  })();
}

/**
 * One fixed sentence for the reset-request form. It is intentionally a
 * constant: the same copy is shown whether or not an account exists for the
 * address, so the form can never be used to enumerate registered emails.
 */
export const RESET_REQUEST_CONFIRMATION_MESSAGE =
  "If an account exists for that address, a reset link is on its way.";
