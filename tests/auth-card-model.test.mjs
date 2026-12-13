import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import test from "node:test";

const require = createRequire(import.meta.url);
const dist = process.env.JAYDI_TTS_TEST_DIST || "/tmp/jaydi-test-tts";

const {
  AUTH_EYEBROW,
  AUTH_MIN_PASSWORD_LENGTH,
  AUTH_MODES,
  getAuthCardModel,
} = require(`${dist}/lib/auth/auth-card-model.js`);

const modes = [...AUTH_MODES];

test("every mode exposes the same eyebrow as sign-in", () => {
  assert.equal(AUTH_EYEBROW, "YOUR INTERVIEW COACH");
  for (const mode of modes) {
    const card = getAuthCardModel(mode);
    assert.equal(card.eyebrow, AUTH_EYEBROW, `mode=${mode}`);
    assert.equal(card.eyebrow, "YOUR INTERVIEW COACH", `mode=${mode}`);
  }
});

test("sign-up has exactly one password and exactly one email field", () => {
  const card = getAuthCardModel("signup");
  const passwords = card.fields.filter((field) => field.type === "password");
  const emails = card.fields.filter((field) => field.type === "email");

  assert.equal(card.fields.length, 2);
  assert.equal(passwords.length, 1, "one password field");
  assert.equal(emails.length, 1, "one email field");

  const [password] = passwords;
  assert.equal(password.id, "password");
  assert.equal(password.label, "Password");
  assert.equal(password.autoComplete, "new-password");
  assert.equal(password.minLength, 8);
  assert.equal(password.minLength, AUTH_MIN_PASSWORD_LENGTH);
  assert.equal(password.required, true);

  const [email] = emails;
  assert.equal(email.id, "email");
  assert.equal(email.label, "Email");
  assert.equal(email.autoComplete, "email");
  assert.equal(email.required, true);
});

test("sign-up renders email then password, like sign-in", () => {
  const signup = getAuthCardModel("signup").fields.map((field) => field.id);
  const signin = getAuthCardModel("signin").fields.map((field) => field.id);
  assert.deepEqual(signup, ["email", "password"]);
  assert.deepEqual(signup, signin, "same field order in both modes");
});

test("sign-in keeps the current-password autocomplete", () => {
  const password = getAuthCardModel("signin").fields.find(
    (field) => field.type === "password",
  );
  assert.equal(password.autoComplete, "current-password");
  assert.equal(password.id, "password");
  assert.equal(password.minLength, 8);
});

test("request-reset has one email field and no password field", () => {
  const card = getAuthCardModel("request-reset");
  assert.equal(card.fields.length, 1);
  assert.equal(card.fields[0].id, "email");
  assert.equal(card.fields[0].type, "email");
  assert.equal(
    card.fields.filter((field) => field.type === "password").length,
    0,
  );
  assert.equal(card.showForgotPassword, false);
});

test("submit label and pending label per mode", () => {
  assert.equal(getAuthCardModel("signin").submitLabel, "Sign in");
  assert.equal(getAuthCardModel("signin").pendingSubmitLabel, "Please wait…");
  assert.equal(getAuthCardModel("signup").submitLabel, "Create account");
  assert.equal(getAuthCardModel("signup").pendingSubmitLabel, "Please wait…");
  assert.equal(
    getAuthCardModel("request-reset").submitLabel,
    "Send reset link",
  );
  assert.equal(getAuthCardModel("request-reset").pendingSubmitLabel, "Sending…");
});

test("headings and descriptions stay per mode", () => {
  assert.equal(getAuthCardModel("signin").heading, "Welcome back");
  assert.equal(getAuthCardModel("signup").heading, "Create your account");
  assert.equal(
    getAuthCardModel("request-reset").heading,
    "Reset your password",
  );
  for (const mode of modes) {
    assert.ok(getAuthCardModel(mode).description.length > 0, `mode=${mode}`);
  }
});

test("Forgot your password? is offered on sign-in only", () => {
  assert.equal(getAuthCardModel("signin").showForgotPassword, true);
  assert.equal(getAuthCardModel("signup").showForgotPassword, false);
  assert.equal(getAuthCardModel("request-reset").showForgotPassword, false);
});

test("every mode can switch to another real mode", () => {
  for (const mode of modes) {
    const card = getAuthCardModel(mode);
    assert.ok(modes.includes(card.switchTarget), `mode=${mode}`);
    assert.notEqual(card.switchTarget, mode, `mode=${mode}`);
    assert.ok(card.switchPrompt.length > 0);
    assert.ok(card.switchLabel.length > 0);
  }
  assert.deepEqual(
    modes.map((mode) => getAuthCardModel(mode).switchTarget),
    ["signup", "signin", "signin"],
  );
  assert.equal(getAuthCardModel("request-reset").clearEmailOnSwitch, true);
});

test("field ids are unique and each has a label, so htmlFor/id always pair", () => {
  for (const mode of modes) {
    const { fields } = getAuthCardModel(mode);
    const ids = fields.map((field) => field.id);
    assert.equal(new Set(ids).size, ids.length, `duplicate id in mode=${mode}`);
    for (const field of fields) {
      assert.ok(field.label.trim().length > 0, `missing label for ${field.id}`);
      assert.ok(
        field.autoComplete.trim().length > 0,
        `missing autocomplete for ${field.id}`,
      );
    }
  }
});

test("the auth page hardcodes no password input of its own", () => {
  // The component renders fields from the model only. A literal password
  // input in the page is how a second one gets added by accident.
  const page = readFileSync(
    new URL("../src/app/auth/page.tsx", import.meta.url),
    "utf8",
  );
  assert.equal(
    (page.match(/type=["']password["']/g) ?? []).length,
    0,
    "auth page.tsx must not declare its own password input",
  );
  assert.equal(
    (page.match(/<input/g) ?? []).length,
    1,
    "auth page.tsx must render exactly one <input> element",
  );
  // Rendered once, outside any mode ternary/branch.
  assert.equal(
    (page.match(/styles\.eyebrow/g) ?? []).length,
    1,
    "one shared eyebrow element",
  );
});
