import Link from "next/link";
import { redirect } from "next/navigation";
import SiteHeader from "@/components/site-header";
import { listTrainings } from "@/lib/db/trainings";
import { distinctResumes, resumePreview } from "@/lib/resumes";
import { SupabaseConfigurationError } from "@/lib/supabase/config";
import { getAuthenticatedUser } from "@/lib/supabase/server";
import styles from "./resumes.module.css";
import UseResumeButton from "./use-resume-button";

export const dynamic = "force-dynamic";

const PREVIEW_CHARS = 180;

function formatDate(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? "Unknown date" : date.toLocaleDateString();
}

function plural(count: number, one: string, many: string): string {
  return `${count} ${count === 1 ? one : many}`;
}

export default async function ResumesPage() {
  let user;
  try {
    user = await getAuthenticatedUser();
  } catch (error) {
    if (error instanceof SupabaseConfigurationError) {
      return (
        <main>
          <h1>Saved resumes</h1>
          <p role="alert">{error.message}</p>
        </main>
      );
    }
    throw error;
  }
  if (!user) {
    redirect("/auth?next=%2Fresumes");
  }

  let trainings;
  try {
    trainings = await listTrainings(user.id);
  } catch (error) {
    if (error instanceof SupabaseConfigurationError) {
      return (
        <main>
          <h1>Saved resumes</h1>
          <p role="alert">{error.message}</p>
        </main>
      );
    }
    throw error;
  }

  // One RLS-scoped fetch; saved resumes are derived from its resume text.
  const resumes = distinctResumes(trainings);

  return (
    <>
      <SiteHeader current="history" />
      <main className={styles.page}>
        <p>
          <Link className={styles.backLink} href="/">
            ← New training
          </Link>
        </p>
        <h1 className={styles.title}>Saved resumes</h1>
        <p className={styles.lede}>
          Every resume you have trained with, saved from your trainings so you
          can start the next one without uploading it again.
        </p>

        {resumes.length === 0 ? (
          <p className={styles.empty}>
            No saved resumes yet — your resume is saved with your first training.{" "}
            <Link href="/">Go home</Link>.
          </p>
        ) : (
          <ul className={styles.grid}>
            {resumes.map((resume) => (
              <li key={resume.key} className={styles.card}>
                <p className={styles.preview}>
                  {resumePreview(resume.text, PREVIEW_CHARS)}
                </p>

                <div className={styles.cardMeta}>
                  <span>Used in {plural(resume.trainingCount, "training", "trainings")}</span>
                  <span aria-hidden="true">·</span>
                  <span>{plural(resume.roleCount, "role", "roles")}</span>
                </div>

                <div className={styles.cardDates}>
                  <span>
                    First used{" "}
                    <time dateTime={resume.firstUsedAt}>
                      {formatDate(resume.firstUsedAt)}
                    </time>
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>
                    Last used{" "}
                    <time dateTime={resume.lastUsedAt}>
                      {formatDate(resume.lastUsedAt)}
                    </time>
                  </span>
                </div>

                <div className={styles.actions}>
                  <UseResumeButton text={resume.text} />
                  <details className={styles.full}>
                    <summary className={styles.fullToggle}>See it in full</summary>
                    <pre className={styles.fullText}>{resume.text.trim()}</pre>
                  </details>
                </div>
              </li>
            ))}
          </ul>
        )}
      </main>
    </>
  );
}
