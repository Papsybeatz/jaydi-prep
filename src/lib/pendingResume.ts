/**
 * The single sessionStorage key used to hand a saved resume from /resumes to
 * the home form. Client-only and deliberately tiny so both sides import one
 * definition (src/app/resumes/use-resume-button.tsx writes it, src/app/page.tsx
 * reads and clears it).
 */
export const PENDING_RESUME_KEY = "jaydi:pending-resume";

/** Read the pending resume, if any; never throws when storage is unavailable. */
export function takePendingResume(): string {
  try {
    const pending = window.sessionStorage.getItem(PENDING_RESUME_KEY);
    window.sessionStorage.removeItem(PENDING_RESUME_KEY);
    return pending ?? "";
  } catch {
    return "";
  }
}

/** Stash a resume for the home form; never throws when storage is unavailable. */
export function stashPendingResume(text: string): void {
  try {
    window.sessionStorage.setItem(PENDING_RESUME_KEY, text);
  } catch {
    // Storage unavailable: the handoff is best-effort, never a page breaker.
  }
}
