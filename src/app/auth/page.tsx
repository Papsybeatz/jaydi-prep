"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { FormEvent, Suspense, useEffect, useState } from "react";
import { isAuthSessionMissingError } from "@supabase/supabase-js";
import {
  confirmationErrorMessage,
  RESET_REQUEST_CONFIRMATION_MESSAGE,
} from "@/lib/auth/callback-params";
import { safeNextPath } from "@/lib/auth/safe-next-path";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import styles from "./auth.module.css";

type AuthMode = "signin" | "signup" | "request-reset";

const RESET_PASSWORD_PATH = "/auth/reset-password";

function AuthForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const nextPath = safeNextPath(searchParams?.get("next") ?? null);
  const confirmationReason = searchParams?.get("reason") ?? null;
  const hasConfirmationError = searchParams?.get("error") === "confirmation";
  const [mode, setMode] = useState<AuthMode>("signin");
  const isSignUp = mode === "signup";
  const isRequestReset = mode === "request-reset";
  const [showSignInAction, setShowSignInAction] = useState(hasConfirmationError);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [errorMessage, setErrorMessage] = useState(() => {
    if (
      !process.env.NEXT_PUBLIC_SUPABASE_URL ||
      !process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
    ) {
      return "Supabase is not configured. Set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY in your environment.";
    }
    return hasConfirmationError ? confirmationErrorMessage(confirmationReason) : "";
  });
  const [statusMessage, setStatusMessage] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    let active = true;
    if (
      !process.env.NEXT_PUBLIC_SUPABASE_URL ||
      !process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
    ) {
      return () => {
        active = false;
      };
    }
    const supabase = createSupabaseBrowserClient();

    supabase.auth.getUser().then(({ data, error }) => {
      if (!active) return;
      if (error && !isAuthSessionMissingError(error)) {
        setErrorMessage("We couldn’t check your session. Please try again.");
      } else if (data.user) {
        router.replace(nextPath);
      }
    }, () => {
      if (active) {
        setErrorMessage("We couldn’t check your session. Please try again.");
      }
    });

    return () => {
      active = false;
    };
  }, [nextPath, router]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorMessage("");
    setStatusMessage("");
    setShowSignInAction(false);
    setIsSubmitting(true);

    try {
      const supabase = createSupabaseBrowserClient();

      if (isRequestReset) {
        // Always the same neutral confirmation, whether or not an account
        // exists for the address — this form must never reveal that. Supabase
        // also returns success for unknown addresses, so any error here is a
        // transport/rate-limit problem and still must not leak the answer.
        try {
          await supabase.auth.resetPasswordForEmail(email, {
            redirectTo: `${window.location.origin}/auth/callback?next=${encodeURIComponent(RESET_PASSWORD_PATH)}`,
          });
        } catch {
          // Deliberately ignored: the copy below cannot depend on the outcome.
        }
        setStatusMessage(RESET_REQUEST_CONFIRMATION_MESSAGE);
        return;
      }

      if (isSignUp) {
        const { data, error } = await supabase.auth.signUp({
          email,
          password,
          options: {
            emailRedirectTo: `${window.location.origin}/auth/callback?next=${encodeURIComponent(nextPath)}`,
          },
        });

        if (error) throw error;
        if (!data.session) {
          setStatusMessage(
            "Check your email for a confirmation link to finish creating your account.",
          );
          return;
        }
      } else {
        const { error } = await supabase.auth.signInWithPassword({
          email,
          password,
        });
        if (error) throw error;
      }

      router.replace(nextPath);
      router.refresh();
    } catch (authError) {
      setErrorMessage(
        authError instanceof Error
          ? authError.message
          : "Authentication failed. Please try again.",
      );
    } finally {
      setIsSubmitting(false);
    }
  }

  function resetMessages() {
    setShowSignInAction(false);
    setErrorMessage("");
    setStatusMessage("");
  }

  return (
    <main className={styles.page}>
      <section className={styles.card} aria-labelledby="auth-title">
        <Link className={styles.brand} href="/">
          <span className={styles.brandMark}>✦</span>
          jaydi<span>.</span>
        </Link>
        <p className={styles.eyebrow}>YOUR INTERVIEW COACH</p>
        <h1 id="auth-title">
          {isRequestReset
            ? "Reset your password"
            : isSignUp
              ? "Create your account"
              : "Welcome back"}
        </h1>
        <p className={styles.description}>
          {isRequestReset
            ? "Enter the email you signed up with and we’ll send you a link to choose a new password."
            : isSignUp
              ? "Save your training privately and pick up whenever you’re ready."
              : "Sign in to continue to your private training workspace."}
        </p>

        {isRequestReset ? (
          <form className={styles.form} onSubmit={handleSubmit}>
            <label htmlFor="email">Email</label>
            <input
              id="email"
              type="email"
              autoComplete="email"
              required
              value={email}
              onChange={(event) => setEmail(event.target.value)}
            />
            {errorMessage && <p className={styles.error} role="alert">{errorMessage}</p>}
            {statusMessage && <p className={styles.status} role="status">{statusMessage}</p>}
            <button type="submit" disabled={isSubmitting}>
              {isSubmitting ? "Sending…" : "Send reset link"}
            </button>
          </form>
        ) : (
          <form className={styles.form} onSubmit={handleSubmit}>
            <label htmlFor="email">Email</label>
            <input
              id="email"
              type="email"
              autoComplete="email"
              required
              value={email}
              onChange={(event) => setEmail(event.target.value)}
            />
            <label htmlFor="password">Password</label>
            <input
              id="password"
              type="password"
              autoComplete={isSignUp ? "new-password" : "current-password"}
              minLength={8}
              required
              value={password}
              onChange={(event) => setPassword(event.target.value)}
            />
            {errorMessage && <p className={styles.error} role="alert">{errorMessage}</p>}
            {statusMessage && <p className={styles.status} role="status">{statusMessage}</p>}
            <button type="submit" disabled={isSubmitting}>
              {isSubmitting
                ? "Please wait…"
                : isSignUp
                  ? "Create account"
                  : "Sign in"}
            </button>
          </form>
        )}

        {!isSignUp && !isRequestReset && (
          <p className={styles.forgotPassword}>
            <button
              type="button"
              onClick={() => {
                setMode("request-reset");
                setPassword("");
                resetMessages();
              }}
            >
              Forgot your password?
            </button>
          </p>
        )}

        {showSignInAction && (
          <p className={styles.secondaryAction}>
            Already confirmed your email?{" "}
            <button
              type="button"
              onClick={() => {
                setMode("signin");
                setShowSignInAction(false);
                setErrorMessage("");
                setStatusMessage("");
              }}
            >
              Sign in instead
            </button>
          </p>
        )}

        {isRequestReset ? (
          <p className={styles.switchMode}>
            Remembered it?{" "}
            <button
              type="button"
              onClick={() => {
                setMode("signin");
                setEmail("");
                resetMessages();
              }}
            >
              Back to sign in
            </button>
          </p>
        ) : (
          <p className={styles.switchMode}>
            {isSignUp ? "Already have an account?" : "New to Jaydi?"}{" "}
            <button
              type="button"
              onClick={() => {
                setMode(isSignUp ? "signin" : "signup");
                setShowSignInAction(false);
                setErrorMessage("");
                setStatusMessage("");
              }}
            >
              {isSignUp ? "Sign in" : "Create an account"}
            </button>
          </p>
        )}
        <Link className={styles.backLink} href="/">Back to Jaydi</Link>
      </section>
    </main>
  );
}

export default function AuthPage() {
  return (
    <Suspense fallback={<main className={styles.page}><p>Loading…</p></main>}>
      <AuthForm />
    </Suspense>
  );
}
