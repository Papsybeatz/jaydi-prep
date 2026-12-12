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
