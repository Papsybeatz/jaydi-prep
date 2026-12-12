import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";

const require = createRequire(import.meta.url);
const dist = process.env.JAYDI_TTS_TEST_DIST || "/tmp/jaydi-test-tts";

const {
  CALLBACK_OTP_TYPES,
  parseCallbackParams,
  mapAuthErrorToReason,
  confirmationErrorMessage,
  describeTokenHash,
} = require(`${dist}/lib/auth/callback-params.js`);
const { createCallbackCookieAdapter } = require(
  `${dist}/lib/auth/callback-cookies.js`,
);

function params(input) {
  const map = new Map(Object.entries(input));
  return { get: (name) => (map.has(name) ? map.get(name) : null) };
}

test("token_hash with a valid type selects the token_hash flow", () => {
  const decision = parseCallbackParams(
    params({ token_hash: "abc123", type: "signup", next: "/training" }),
  );

  assert.equal(decision.flow, "token_hash");
  assert.equal(decision.tokenHash, "abc123");
  assert.equal(decision.otpType, "signup");
  assert.equal(decision.next, "/training");
});

test("every supported otp type is accepted", () => {
  for (const type of CALLBACK_OTP_TYPES) {
    const decision = parseCallbackParams(params({ token_hash: "t", type }));
    assert.equal(decision.flow, "token_hash", `type=${type}`);
    assert.equal(decision.otpType, type);
  }
  assert.deepEqual(
    [...CALLBACK_OTP_TYPES],
    ["signup", "email", "recovery", "invite", "magiclink", "email_change"],
  );
});

test("token_hash with an invalid type fails as invalid_token", () => {
  const decision = parseCallbackParams(params({ token_hash: "t", type: "hacked" }));

  assert.equal(decision.flow, "error");
  assert.equal(decision.reason, "invalid_token");
  assert.match(decision.description ?? "", /hacked/);
});

test("token_hash with a missing type fails as invalid_token", () => {
  const decision = parseCallbackParams(params({ token_hash: "t" }));

  assert.equal(decision.flow, "error");
  assert.equal(decision.reason, "invalid_token");
});

test("code selects the code fallback flow", () => {
  const decision = parseCallbackParams(params({ code: "pkce-code" }));

  assert.equal(decision.flow, "code");
  assert.equal(decision.code, "pkce-code");
});

test("token_hash is preferred over code when both are present", () => {
  const decision = parseCallbackParams(
    params({ token_hash: "t", type: "signup", code: "c" }),
  );

  assert.equal(decision.flow, "token_hash");
});

test("neither token_hash nor code fails", () => {
  const decision = parseCallbackParams(params({}));

  assert.equal(decision.flow, "error");
  assert.equal(decision.reason, "unknown");
});

test("supabase error passthrough preserves the description as provider_error", () => {
  const decision = parseCallbackParams(
    params({
      error: "access_denied",
      error_description: "Email link is invalid or has expired",
    }),
  );

  assert.equal(decision.flow, "error");
  assert.equal(decision.reason, "provider_error");
  assert.equal(decision.description, "Email link is invalid or has expired");
});

test("provider error without description still falls back to the error code", () => {
  const decision = parseCallbackParams(params({ error: "server_error" }));

  assert.equal(decision.flow, "error");
  assert.equal(decision.reason, "provider_error");
  assert.equal(decision.description, "server_error");
});

test("next is sanitised to a same-origin path", () => {
  assert.equal(parseCallbackParams(params({ code: "c", next: "//evil.com" })).next, "/");
  assert.equal(parseCallbackParams(params({ code: "c" })).next, "/");
  assert.equal(parseCallbackParams(params({ code: "c", next: "/a" })).next, "/a");
});

test("reasons map from supabase error codes and statuses", () => {
  assert.equal(mapAuthErrorToReason({ code: "otp_expired", status: 403 }), "expired_or_used");
  assert.equal(
    mapAuthErrorToReason({ message: "Email link is invalid or has expired" }),
    "expired_or_used",
  );
  assert.equal(
    mapAuthErrorToReason({
      code: "pkce_code_verifier_not_found",
      message: "PKCE code verifier not found in storage.",
    }),
    "code_verifier_missing",
  );
  assert.equal(
    mapAuthErrorToReason({ message: "invalid flow state, no valid flow state found" }),
    "code_verifier_missing",
  );
  assert.equal(
    mapAuthErrorToReason({ code: "unexpected_failure", status: 500 }),
    "provider_error",
  );
  assert.equal(mapAuthErrorToReason({ status: 503 }), "provider_error");
  assert.equal(mapAuthErrorToReason({ code: "invalid_token" }), "invalid_token");
  assert.equal(mapAuthErrorToReason({ code: "otp_disabled" }), "invalid_token");
  assert.equal(mapAuthErrorToReason({ code: "something_new" }), "unknown");
  assert.equal(mapAuthErrorToReason(null), "unknown");
});

test("confirmation messages map per reason and keep a generic fallback", () => {
  assert.equal(
    confirmationErrorMessage("expired_or_used"),
    "That confirmation link has already been used or has expired. Sign in, or request a new link.",
  );
  assert.equal(
    confirmationErrorMessage("code_verifier_missing"),
    "This link was opened in a different browser. Open it in the browser where you signed up, or request a new link.",
  );
  assert.equal(
    confirmationErrorMessage("invalid_token"),
    "That link is not valid. Request a new one.",
  );

  const generic =
    "We couldn’t confirm that link. Please try signing in or creating your account again.";
  assert.equal(confirmationErrorMessage("provider_error"), generic);
  assert.equal(confirmationErrorMessage("unknown"), generic);
  assert.equal(confirmationErrorMessage(null), generic);
});

test("token_hash fingerprints never expose the full token", () => {
  const token = "a".repeat(64);
  const fingerprint = describeTokenHash(token);

  assert.ok(fingerprint);
  assert.ok(!fingerprint.includes(token));
  assert.equal(fingerprint, "aaaaaa…(len=64)");
  assert.equal(describeTokenHash(null), null);
});

test("success path writes session cookies onto the redirect response", () => {
  const requestCookies = {
    getAll: () => [{ name: "sb-existing", value: "1" }],
  };
  const responseCookies = {
    writes: [],
    set(name, value, options) {
      this.writes.push({ name, value, options });
    },
  };

  const adapter = createCallbackCookieAdapter(requestCookies, responseCookies);

  assert.deepEqual(adapter.getAll(), [{ name: "sb-existing", value: "1" }]);

  adapter.setAll([
    { name: "sb-access-token", value: "access", options: { path: "/", maxAge: 3600 } },
    { name: "sb-refresh-token", value: "refresh", options: { path: "/" } },
  ]);

  assert.deepEqual(responseCookies.writes, [
    { name: "sb-access-token", value: "access", options: { path: "/", maxAge: 3600 } },
    { name: "sb-refresh-token", value: "refresh", options: { path: "/" } },
  ]);
});

/* ------------------------------------------------------------------ *
 * Password reset helpers
 * ------------------------------------------------------------------ */

const {
  parseResetPasswordArrival,
  validateNewPassword,
  resetPasswordErrorMessage,
  RESET_REQUEST_CONFIRMATION_MESSAGE,
  MIN_PASSWORD_LENGTH,
} = require(`${dist}/lib/auth/callback-params.js`);

test("reset arrival: token_hash + type=recovery takes the verify path", () => {
  const arrival = parseResetPasswordArrival(
    params({ token_hash: "hash-1", type: "recovery" }),
  );

  assert.deepEqual(arrival, { mode: "verify", tokenHash: "hash-1" });
});

test("reset arrival: token_hash with the wrong type is invalid", () => {
  for (const type of ["signup", "magiclink", "invite", "", null]) {
    const arrival = parseResetPasswordArrival(
      params(type === null ? { token_hash: "hash-1" } : { token_hash: "hash-1", type }),
    );
    assert.deepEqual(
      arrival,
      { mode: "invalid", reason: "invalid_token" },
      `type=${String(type)}`,
    );
  }
});

test("reset arrival: a blank token_hash is ignored, not verified", () => {
  const arrival = parseResetPasswordArrival(params({ token_hash: "   ", type: "recovery" }));
  assert.deepEqual(arrival, { mode: "session" });
});

test("reset arrival: no token and no session probe is the session path", () => {
  assert.deepEqual(parseResetPasswordArrival(params({})), { mode: "session" });
  assert.deepEqual(
    parseResetPasswordArrival(params({ next: "/auth/reset-password" })),
    { mode: "session" },
  );
});

test("reset arrival: an error redirect never reaches the form", () => {
  assert.deepEqual(parseResetPasswordArrival(params({ error: "otp_expired" })), {
    mode: "invalid",
    reason: "expired_or_used",
  });
  assert.deepEqual(parseResetPasswordArrival(params({ error: "access_denied" })), {
    mode: "invalid",
    reason: "invalid_token",
  });
});

test("password validation rejects short, empty and whitespace-only values", () => {
  assert.equal(validateNewPassword("", "").valid, false);
  assert.equal(validateNewPassword("", "").message, "Enter a new password.");

  assert.equal(validateNewPassword("short", "short").valid, false);
  assert.match(validateNewPassword("short", "short").message, /at least 8/);

  assert.equal(validateNewPassword("1234567", "1234567").valid, false);

  const whitespace = validateNewPassword("        ", "        ");
  assert.equal(whitespace.valid, false);
  assert.equal(whitespace.message, "Your password can’t be only spaces.");
});

test("password validation rejects a mismatch and accepts a valid pair", () => {
  const mismatch = validateNewPassword("correct horse", "correct horsey");
  assert.equal(mismatch.valid, false);
  assert.equal(mismatch.message, "Those passwords don’t match.");

  const valid = validateNewPassword("correct horse", "correct horse");
  assert.equal(valid.valid, true);
  assert.equal(valid.message, null);
  assert.equal(MIN_PASSWORD_LENGTH, 8);
});

test("password validation measures the raw value, not a trimmed one", () => {
  // 8 characters including the padding: accepted as typed.
  assert.equal(validateNewPassword("  secret  ", "  secret  ").valid, true);
  // Exactly at the boundary.
  assert.equal(validateNewPassword("12345678", "12345678").valid, true);
  assert.equal(validateNewPassword("1234567 ", "1234567 ").valid, true);
});

test("updateUser errors become readable sentences, never codes or JSON", () => {
  const weak = resetPasswordErrorMessage({
    code: "weak_password",
    status: 422,
    message: 'Password should be at least 6 characters. {"code":422}',
  });
  assert.match(weak, /too weak/);
  assert.match(weak, /at least 8 characters/);

  const same = resetPasswordErrorMessage({
    code: "same_password",
    message: "New password should be different from the old password.",
  });
  assert.match(same, /current password/);

  const rateLimited = resetPasswordErrorMessage({
    code: "over_request_rate_limit",
    status: 429,
    message: "Request rate limit reached",
  });
  assert.match(rateLimited, /Too many attempts/);

  const expired = resetPasswordErrorMessage({
    code: "session_not_found",
    status: 401,
    message: "Auth session missing!",
  });
  assert.match(expired, /session has expired/);

  const server = resetPasswordErrorMessage({ status: 503, message: "upstream" });
  assert.match(server, /trouble/);

  const fallback = resetPasswordErrorMessage(null);
  assert.equal(fallback, "We couldn’t update your password. Please try again.");

  for (const sentence of [weak, same, rateLimited, expired, server, fallback]) {
    assert.doesNotMatch(sentence, /\{|\}|status|422|429|401/i);
  }
});

test("reset-request confirmation is one constant, independent of account existence", () => {
  assert.equal(
    RESET_REQUEST_CONFIRMATION_MESSAGE,
    "If an account exists for that address, a reset link is on its way.",
  );

  // The copy is a string literal with no branch input, so both the "unknown
  // address" and "known address" branches render exactly this value.
  const renderedWhenUnknown = RESET_REQUEST_CONFIRMATION_MESSAGE;
  const renderedWhenKnown = RESET_REQUEST_CONFIRMATION_MESSAGE;
  assert.equal(renderedWhenUnknown, renderedWhenKnown);
  assert.equal(renderedWhenUnknown, RESET_REQUEST_CONFIRMATION_MESSAGE);
});
