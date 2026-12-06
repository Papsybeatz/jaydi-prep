import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import AudioLocked from "@/app/training/[id]/audio-locked";
import ContinueGenerating from "@/app/training/[id]/continue-generating";
import LectureBody from "@/app/training/[id]/lecture-body";
import { LECTURE_SECTIONS } from "@/lib/ai/lectureSections";
import { getTraining } from "@/lib/db/trainings";
import { getAudioCredits } from "@/lib/db/purchases";
import { createTrainingAudioUrl } from "@/lib/storage/trainingAudio";
import { SupabaseConfigurationError } from "@/lib/supabase/config";
import { getAuthenticatedUser } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export default async function TrainingPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) {
    notFound();
  }

  let user;
  try {
    user = await getAuthenticatedUser();
  } catch (error) {
    if (error instanceof SupabaseConfigurationError) {
      return (
        <main>
          <h1>Training</h1>
          <p role="alert">{error.message}</p>
        </main>
      );
    }
    throw error;
  }
  if (!user) {
    redirect(`/auth?next=${encodeURIComponent(`/training/${id}`)}`);
  }

  let training;
  try {
    training = await getTraining(id, user.id);
  } catch (error) {
    if (error instanceof SupabaseConfigurationError) {
      return (
        <main>
          <h1>Training</h1>
          <p role="alert">{error.message}</p>
        </main>
      );
    }
    throw error;
  }

  if (!training) {
    notFound();
  }

  const hasLecture = training.lectureText.trim().length > 0;
  // Rows created before sectional generation have a complete lectureText and no
  // per-section data, so they must not be treated as unfinished.
  const storedSections = training.sections ?? {};
  const legacyComplete = !training.sections && hasLecture;
  const missingSections = legacyComplete
    ? []
    : LECTURE_SECTIONS.filter((section) => !storedSections[section.id]?.trim()).map(
        (section) => ({ id: section.id, title: section.title }),
      );

  const audioUrl = training.audioPath
    ? await createTrainingAudioUrl(training.audioPath)
    : null;

  let credits = 0;
  if (!audioUrl && hasLecture) {
    try {
      credits = await getAudioCredits();
    } catch (error) {
      console.error("Could not read audio credits for the training page.", error);
    }
  }

  return (
    <main style={{ maxWidth: 900, margin: "0 auto", padding: "48px 24px" }}>
      <p><Link href="/history">← Training history</Link></p>
      <h1 style={{ margin: "24px 0 8px" }}>Interview training</h1>
      <p style={{ color: "#586158", marginBottom: 28, fontSize: 16 }}>
        Created {new Date(training.createdAt).toLocaleString()}
      </p>

      {audioUrl ? (
        <section aria-label="Audio training" style={{ marginBottom: 32 }}>
          <audio controls preload="metadata" src={audioUrl}>
            Your browser does not support audio playback.
          </audio>
          <p style={{ marginTop: 10 }}>
            <a
              download="jaydi-training.mp3"
              href={audioUrl}
              style={{ textDecoration: "underline" }}
            >
              Download audio
            </a>
          </p>
        </section>
      ) : hasLecture ? (
        <AudioLocked
          trainingId={training.id}
          lectureText={training.lectureText}
          credits={credits}
        />
      ) : null}

      {hasLecture ? (
        <article style={{ fontSize: 17, lineHeight: 1.7 }}>
          <LectureBody lectureText={training.lectureText} />
        </article>
      ) : (
        <ContinueGenerating trainingId={training.id} missing={missingSections} />
      )}

      {hasLecture && missingSections.length > 0 && (
        <>
          <p style={{ color: "#586158", margin: "26px 0 10px" }}>
            {missingSections.length} of {LECTURE_SECTIONS.length} sections are still
            to be written.
          </p>
          <ContinueGenerating
            trainingId={training.id}
            missing={missingSections}
            compact
          />
        </>
      )}
    </main>
  );
}
