import Link from "next/link";
import { redirect } from "next/navigation";
import SiteHeader from "@/components/site-header";
import { listTrainings } from "@/lib/db/trainings";
import { groupTrainingsByRole } from "@/lib/roles";
import { SupabaseConfigurationError } from "@/lib/supabase/config";
import { getAuthenticatedUser } from "@/lib/supabase/server";
import styles from "./history.module.css";

export const dynamic = "force-dynamic";

function formatDate(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? "Unknown date" : date.toLocaleDateString();
}

export default async function HistoryPage() {
  let user;
  try {
    user = await getAuthenticatedUser();
  } catch (error) {
    if (error instanceof SupabaseConfigurationError) {
      return (
        <main>
          <h1>Training history</h1>
          <p role="alert">{error.message}</p>
        </main>
      );
    }
    throw error;
  }
  if (!user) {
    redirect("/auth?next=%2Fhistory");
  }

  let trainings;
  try {
    trainings = await listTrainings(user.id);
  } catch (error) {
    if (error instanceof SupabaseConfigurationError) {
      return (
        <main>
          <h1>Training history</h1>
          <p role="alert">{error.message}</p>
        </main>
      );
    }
    throw error;
  }

  // One RLS-scoped fetch; roles are derived from it, never stored.
  const roles = groupTrainingsByRole(trainings);

  return (
    <>
      <SiteHeader current="history" />
      <main className={styles.page}>
        <p>
          <Link className={styles.backLink} href="/">
            ← New training
          </Link>
        </p>
        <h1 className={styles.title}>Training history</h1>
        <p className={styles.lede}>
          Every role you have prepared for, grouped so you can reopen its resume,
          job description and trainings.
        </p>

        {roles.length === 0 ? (
          <p className={styles.empty}>
            No trainings yet — <Link href="/">start your first one</Link>.
          </p>
        ) : (
          <ul className={styles.grid}>
            {roles.map((role) => (
              <li key={role.key}>
                <Link className={styles.card} href={`/roles/${role.key}`}>
                  <div className={styles.cardHead}>
                    <span className={styles.cardTitle}>{role.title}</span>
                    <span className={styles.chevron} aria-hidden="true">
                      →
                    </span>
                  </div>
                  <div className={styles.cardMeta}>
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
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </main>
    </>
  );
}
