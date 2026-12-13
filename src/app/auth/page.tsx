"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { FormEvent, Fragment, Suspense, useEffect, useState } from "react";
import { isAuthSessionMissingError } from "@supabase/supabase-js";
import {
  confirmationErrorMessage,
  RESET_REQUEST_CONFIRMATION_MESSAGE,
} from "@/lib/auth/callback-params";
import { getAuthCardModel, type AuthMode } from "@/lib/auth/auth-card-model";
import { safeNextPath } from "@/lib/auth/safe-next-path";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import styles from "./auth.module.css";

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
  const card = getAuthCardModel(mode);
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
        <p className={styles.eyebrow}>{card.eyebrow}</p>
        <h1 id="auth-title">{card.heading}</h1>
        <p className={styles.description}>{card.description}</p>

        {/* One form for every mode. The field list comes from the card model,
            so a mode can never render two password inputs. */}
        <form className={styles.form} onSubmit={handleSubmit}>
          {card.fields.map((field) => (
            <Fragment key={field.id}>
              <label htmlFor={field.id}>{field.label}</label>
              <input
                id={field.id}
                type={field.type}
                autoComplete={field.autoComplete}
                minLength={field.minLength}
                required={field.required}
                value={field.id === "email" ? email : password}
                onChange={(event) =>
                  field.id === "email"
                    ? setEmail(event.target.value)
                    : setPassword(event.target.value)
                }
              />
            </Fragment>
          ))}
          {errorMessage && <p className={styles.error} role="alert">{errorMessage}</p>}
          {statusMessage && <p className={styles.status} role="status">{statusMessage}</p>}
          <button type="submit" disabled={isSubmitting}>
            {isSubmitting ? card.pendingSubmitLabel : card.submitLabel}
          </button>
        </form>

        {card.showForgotPassword && (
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

        <p className={styles.switchMode}>
          {card.switchPrompt}{" "}
          <button
            type="button"
            onClick={() => {
              setMode(card.switchTarget);
              if (card.clearEmailOnSwitch) setEmail("");
              resetMessages();
            }}
          >
            {card.switchLabel}
          </button>
        </p>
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
