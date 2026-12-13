/**
 * The /auth card rendered as data.
 *
 * The card is one shared form, not one per mode, so the field list lives here
 * as a single source of truth. That is deliberate: the field model can never
 * describe two password inputs or two email inputs, and every mode renders the
 * same eyebrow and the same input styling. tests/auth-card-model.test.mjs pins
 * these invariants.
 */

export const AUTH_MODES = ["signin", "signup", "request-reset"] as const;

export type AuthMode = (typeof AUTH_MODES)[number];

/** The one eyebrow every auth card mode shows. */
export const AUTH_EYEBROW = "YOUR INTERVIEW COACH";

export const AUTH_MIN_PASSWORD_LENGTH = 8;

export type AuthFieldId = "email" | "password";

export type AuthField = {
  /** Also the DOM id, and the target of the label's htmlFor. */
  id: AuthFieldId;
  label: string;
  type: "email" | "password";
  autoComplete: string;
  required: boolean;
  minLength?: number;
};

export type AuthCardModel = {
  mode: AuthMode;
  eyebrow: string;
  heading: string;
  description: string;
  /** Rendered in order. Never contains more than one field per id/type. */
  fields: readonly AuthField[];
  submitLabel: string;
  pendingSubmitLabel: string;
  showForgotPassword: boolean;
  switchPrompt: string;
  switchLabel: string;
  switchTarget: AuthMode;
  /** Only the reset request starts over with an empty email box. */
  clearEmailOnSwitch: boolean;
};

const EMAIL_FIELD: AuthField = {
  id: "email",
  label: "Email",
  type: "email",
  autoComplete: "email",
  required: true,
};

function passwordField(mode: AuthMode): AuthField {
  return {
    id: "password",
    label: "Password",
    type: "password",
    // Sign-up asks the browser to offer a new password; sign-in fills the
    // saved one. Both render the identical single input.
    autoComplete: mode === "signup" ? "new-password" : "current-password",
    required: true,
    minLength: AUTH_MIN_PASSWORD_LENGTH,
  };
}

/**
 * Defensive guard: the card must never render the same field twice. A
 * duplicated password input is exactly the bug class this model exists to
 * make impossible, so a bad model fails loudly instead of rendering.
 */
function assertSingleFieldsPerKind(fields: readonly AuthField[]): void {
  const seen = new Set<AuthFieldId>();
  for (const field of fields) {
    if (seen.has(field.id)) {
      throw new Error(`Auth card field "${field.id}" declared more than once`);
    }
    seen.add(field.id);
  }

  const passwords = fields.filter((field) => field.type === "password").length;
  const emails = fields.filter((field) => field.type === "email").length;
  if (passwords > 1 || emails > 1) {
    throw new Error(
      `Auth card must have at most one password and one email field (got ${passwords} password, ${emails} email)`,
    );
  }
}

export function getAuthCardModel(mode: AuthMode): AuthCardModel {
  const fields: readonly AuthField[] =
    mode === "request-reset" ? [EMAIL_FIELD] : [EMAIL_FIELD, passwordField(mode)];

  assertSingleFieldsPerKind(fields);

  if (mode === "request-reset") {
    return {
      mode,
      eyebrow: AUTH_EYEBROW,
      heading: "Reset your password",
      description:
        "Enter the email you signed up with and we’ll send you a link to choose a new password.",
      fields,
      submitLabel: "Send reset link",
      pendingSubmitLabel: "Sending…",
      showForgotPassword: false,
      switchPrompt: "Remembered it?",
      switchLabel: "Back to sign in",
      switchTarget: "signin",
      clearEmailOnSwitch: true,
    };
  }

  if (mode === "signup") {
    return {
      mode,
      eyebrow: AUTH_EYEBROW,
      heading: "Create your account",
      description:
        "Save your training privately and pick up whenever you’re ready.",
      fields,
      submitLabel: "Create account",
      pendingSubmitLabel: "Please wait…",
      showForgotPassword: false,
      switchPrompt: "Already have an account?",
      switchLabel: "Sign in",
      switchTarget: "signin",
      clearEmailOnSwitch: false,
    };
  }

  return {
    mode,
    eyebrow: AUTH_EYEBROW,
    heading: "Welcome back",
    description: "Sign in to continue to your private training workspace.",
    fields,
    submitLabel: "Sign in",
    pendingSubmitLabel: "Please wait…",
    showForgotPassword: true,
    switchPrompt: "New to Jaydi?",
    switchLabel: "Create an account",
    switchTarget: "signup",
    clearEmailOnSwitch: false,
  };
}
