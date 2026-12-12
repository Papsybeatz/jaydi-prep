"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { FormEvent, Suspense, useEffect, useRef, useState } from "react";
import {
  parseResetPasswordArrival,
  resetPasswordErrorMessage,
  validateNewPassword,
  MIN_PASSWORD_LENGTH,
} from "@/lib/auth/callback-params";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import styles from "./reset-password.module.css";

type Phase = "checking" | "form" | "success" | "invalid";

const EMPTY_PARAMS = { get: () => null };

function hasSupabaseConfig() {
  return Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL &&
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
  );
}

const CONFIG_MESSAGE =
  "Supabase is not configured. Set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY in your environment.";

function ResetPasswordCard() {
  const searchParams = useSearchParams();
  const arrival = parseResetPasswordArrival(searchParams ?? EMPTY_PARAMS);
  const configMissing = !hasSupabaseConfig();
  const [probeResult, setProbeResult] = useState<"checking" | "form" | "invalid">(
    "checking",
  );
  const [succeeded, setSucceeded] = useState(false);
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [errorMessage, setErrorMessage] = useState(() =>
    hasSupabaseConfig() ? "" : CONFIG_MESSAGE,
  );
  const [fieldError, setFieldError] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const probed = useRef(false);

  // The phase is derived, never assigned during render's effect phase:
  //   * an unusable link (bad type, stale error redirect) is invalid up front;
  //   * no Supabase config can only fall back to the form, which reports why on
  //     submit;
  //   * otherwise the probe below decides between checking/form/invalid.
  const phase: Phase = succeeded
    ? "success"
    : arrival.mode === "invalid"
      ? "invalid"
      : configMissing
        ? "form"
        : probeResult;

  useEffect(() => {
    if (probed.current) return;
    if (arrival.mode === "invalid" || configMissing) return;
    probed.current = true;

    let active = true;
    const supabase = createSupabaseBrowserClient();

    if (arrival.mode === "session") {
      // /auth/callback already verified the recovery token and left a session
      // in the cookies. No token and no session means the link is dead.
      supabase.auth.getUser().then(
        ({ data, error }) => {
          if (!active) return;
          setProbeResult(!error && data.user ? "form" : "invalid");
        },
        () => {
          if (active) setProbeResult("invalid");
        },
      );
    } else {
      // Direct link: token_hash + type=recovery is verified in the browser.
      supabase.auth
        .verifyOtp({ token_hash: arrival.tokenHash, type: "recovery" })
        .then(
          ({ error }) => {
            if (active) setProbeResult(error ? "invalid" : "form");
          },
          () => {
            if (active) setProbeResult("invalid");
          },
        );
    }

    return () => {
      active = false;
    };
  }, [arrival, configMissing]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorMessage("");

    const validation = validateNewPassword(password, confirmation);
    setFieldError(validation.message ?? "");
    if (!validation.valid) return;

    setIsSubmitting(true);
    try {
      const supabase = createSupabaseBrowserClient();
      const { error } = await supabase.auth.updateUser({ password });
      if (error) throw error;

      // The recovery link established a real session, so the user is already
      // signed in here — the success state never asks them to sign in again.
      setPassword("");
      setConfirmation("");
      setSucceeded(true);
    } catch (cause) {
      setErrorMessage(
        resetPasswordErrorMessage(
          cause && typeof cause === "object"
            ? (cause as { code?: string; status?: number; message?: string })
            : null,
        ),
      );
      // Field values are intentionally kept so the user can adjust them.
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <main className={styles.page}>
      <section className={styles.card} aria-labelledby="reset-title">
        <Link className={styles.brand} href="/">
          <span className={styles.brandMark}>✦</span>
          jaydi<span>.</span>
        </Link>

        {phase === "checking" && (
          <>
            <p className={styles.eyebrow}>PASSWORD RESET</p>
            <h1 id="reset-title">Checking your link</h1>
            <p className={styles.checking} role="status">
              One moment while we verify your reset link…
            </p>
          </>
        )}

        {phase === "form" && (
          <>
            <p className={styles.eyebrow}>PASSWORD RESET</p>
            <h1 id="reset-title">Choose a new password</h1>
            <p className={styles.description}>
              Pick something you haven’t used on Jaydi before. You’ll stay
              signed in once it’s saved.
            </p>

            <form className={styles.form} onSubmit={handleSubmit} noValidate>
              <label htmlFor="new-password">New password</label>
              <input
                id="new-password"
                name="password"
                type="password"
                autoComplete="new-password"
                minLength={MIN_PASSWORD_LENGTH}
                required
                aria-invalid={fieldError ? true : undefined}
                aria-describedby="password-hint"
                value={password}
                onChange={(event) => {
                  setPassword(event.target.value);
                  setFieldError("");
                }}
              />
              <p className={styles.hint} id="password-hint">
                At least {MIN_PASSWORD_LENGTH} characters.
              </p>

              <label htmlFor="confirm-password">Confirm new password</label>
              <input
                id="confirm-password"
                name="confirm-password"
                type="password"
                autoComplete="new-password"
                minLength={MIN_PASSWORD_LENGTH}
                required
                aria-invalid={fieldError ? true : undefined}
                value={confirmation}
                onChange={(event) => {
                  setConfirmation(event.target.value);
                  setFieldError("");
                }}
              />

              {fieldError && (
                <p className={styles.error} role="alert">
                  {fieldError}
                </p>
              )}
              {errorMessage && (
                <p className={styles.error} role="alert">
                  {errorMessage}
                </p>
              )}

              <button type="submit" disabled={isSubmitting}>
                {isSubmitting ? "Updating…" : "Update password"}
              </button>
            </form>
          </>
        )}

        {phase === "success" && (
          <>
            <p className={styles.eyebrow}>PASSWORD RESET</p>
            <h1 id="reset-title">Your password is updated</h1>
            <p className={styles.description}>
              You’re signed in and ready to go. Use the new password the next
              time you sign in.
            </p>

            <div className={styles.actions}>
              <Link className={styles.primaryAction} href="/">
                Start a training
              </Link>
              <Link className={styles.secondaryAction} href="/history">
                Go to history
              </Link>
            </div>
          </>
        )}

        {phase === "invalid" && (
          <>
            <p className={styles.eyebrow}>PASSWORD RESET</p>
            <h1 id="reset-title">This link has expired</h1>
            <p className={styles.description}>
              Reset links only work once, and they don’t last long. This one has
              expired or has already been used.
            </p>

            <p className={styles.notice}>
              Request a new link and we’ll email you a fresh one.
            </p>

            <div className={styles.actions}>
              <Link className={styles.primaryAction} href="/auth">
                Request a new link
              </Link>
            </div>
          </>
        )}

        <Link className={styles.backLink} href="/">
          Back to Jaydi
        </Link>
      </section>
    </main>
  );
}

export default function ResetPasswordPage() {
  return (
    <Suspense
      fallback={
        <main className={styles.page}>
          <p>Checking your reset link…</p>
        </main>
      }
    >
      <ResetPasswordCard />
    </Suspense>
  );
}
