import Link from "next/link";
import { redirect } from "next/navigation";
import SiteHeader from "@/components/site-header";
import { isLegacyTruncatedLecture } from "@/lib/ai/legacyLecture";
import { listTrainings } from "@/lib/db/trainings";
import { getJobTitle } from "@/lib/jobTitle";
import { SupabaseConfigurationError } from "@/lib/supabase/config";
import { getAuthenticatedUser } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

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

  return (
    <>
      <SiteHeader current="history" />
      <main style={{ maxWidth: 900, margin: "0 auto", padding: "48px 24px" }}>
        <p><Link href="/">← New training</Link></p>
        <h1 style={{ margin: "24px 0 8px" }}>Training history</h1>
        <p style={{ color: "#586158", marginBottom: 24 }}>
          Revisit your interview preparation sessions.
        </p>

        {trainings.length === 0 ? (
          <p>No trainings yet. Your completed trainings will appear here.</p>
        ) : (
          <ul style={{ display: "grid", gap: 12, listStyle: "none" }}>
            {trainings.map((training) => (
              <li
                key={training.id}
                style={{
                  border: "1px solid #e0e5de",
                  borderRadius: 10,
                  padding: 18,
                }}
              >
                <div
                  style={{
                    display: "flex",
                    flexWrap: "wrap",
                    alignItems: "baseline",
                    gap: 10,
                  }}
                >
                  <Link
                    href={`/training/${training.id}`}
                    style={{ fontSize: 18, fontWeight: 650 }}
                  >
                    {getJobTitle(training.jobDescription)}
                  </Link>
                  {isLegacyTruncatedLecture(training) && (
                    <span
                      style={{
                        border: "1px solid #ecdfc4",
                        borderRadius: 999,
                        background: "#fbf6ec",
                        color: "#6b5a33",
                        fontSize: 12,
                        fontWeight: 600,
                        letterSpacing: "0.02em",
                        padding: "3px 9px",
                      }}
                    >
                      Needs regenerating
                    </span>
                  )}
                </div>
                <p style={{ color: "#586158", fontSize: 14, marginTop: 8 }}>
                  {new Date(training.createdAt).toLocaleString()}
                </p>
              </li>
            ))}
          </ul>
        )}
      </main>
    </>
  );
}
