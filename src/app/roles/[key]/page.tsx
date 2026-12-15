import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import SiteHeader from "@/components/site-header";
import { listTrainings } from "@/lib/db/trainings";
import { groupTrainingsByRole } from "@/lib/roles";
import { SupabaseConfigurationError } from "@/lib/supabase/config";
import { getAuthenticatedUser } from "@/lib/supabase/server";
import styles from "./role.module.css";

export const dynamic = "force-dynamic";

function formatDate(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? "Unknown date" : date.toLocaleDateString();
}

export default async function RolePage({
  params,
}: {
  params: Promise<{ key: string }>;
}) {
  const { key } = await params;

  let user;
  try {
    user = await getAuthenticatedUser();
  } catch (error) {
    if (error instanceof SupabaseConfigurationError) {
      return (
        <main>
          <h1>Role</h1>
          <p role="alert">{error.message}</p>
        </main>
      );
    }
    throw error;
  }
  if (!user) {
    redirect(`/auth?next=${encodeURIComponent(`/roles/${key}`)}`);
  }

  let trainings;
  try {
    trainings = await listTrainings(user.id);
  } catch (error) {
    if (error instanceof SupabaseConfigurationError) {
      return (
        <main>
          <h1>Role</h1>
          <p role="alert">{error.message}</p>
        </main>
      );
    }
    throw error;
  }

  // Roles are derived from the user's own rows; no other lookup exists.
  const role = groupTrainingsByRole(trainings).find((group) => group.key === key);
  if (!role) {
    notFound();
  }

  const byId = new Map(trainings.map((training) => [training.id, training]));
  const roleTrainings = role.trainingIds
    .map((id) => byId.get(id))
    .filter((training) => training !== undefined);
  const latest = roleTrainings[0];
  if (!latest) {
    notFound();
  }

  return (
    <>
      <SiteHeader current="history" />
      <main className={styles.page}>
        <p>
          <Link className={styles.backLink} href="/history">
            ← All roles
          </Link>
        </p>

        <header className={styles.hero}>
          <h1 className={styles.title}>{role.title}</h1>
          <p className={styles.meta}>
            <span>
              {role.trainingCount} training
              {role.trainingCount === 1 ? "" : "s"}
            </span>
            <span aria-hidden="true">·</span>
            <span>
              Latest{" "}
              <time dateTime={role.latestCreatedAt}>
                {formatDate(role.latestCreatedAt)}
              </time>
            </span>
            {role.narratedCount > 0 && (
              <span className={styles.pill}>Narrated</span>
            )}
          </p>
        </header>

        <section className={styles.section} aria-labelledby="job-description">
          <h2 className={styles.sectionTitle} id="job-description">
            Job description
          </h2>
          <p className={styles.prose}>{latest.jobDescription.trim()}</p>
        </section>

        <section className={styles.section} aria-labelledby="resume-used">
          <h2 className={styles.sectionTitle} id="resume-used">
            Resume used
          </h2>
          <p className={styles.sectionNote}>
            From your most recent training for this role. Earlier trainings may
            have used an earlier resume.
          </p>
          <p className={styles.prose}>{latest.resume.trim()}</p>
        </section>

        <section className={styles.section} aria-labelledby="trainings">
          <h2 className={styles.sectionTitle} id="trainings">
            Trainings
          </h2>
          <ul className={styles.trainings}>
            {roleTrainings.map((training) => {
              const isNarrated =
                typeof training.audioPath === "string" &&
                training.audioPath.trim() !== "";
              return (
                <li key={training.id}>
                  <Link
                    className={styles.trainingCard}
                    href={`/training/${training.id}`}
                  >
                    <span className={styles.trainingDate}>
                      <time dateTime={new Date(training.createdAt).toISOString()}>
                        {new Date(training.createdAt).toLocaleString()}
                      </time>
                    </span>
                    <span className={styles.trainingMeta}>
                      <span>{isNarrated ? "Narrated" : "Not narrated yet"}</span>
                      <span aria-hidden="true">→</span>
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </section>
      </main>
    </>
  );
}
