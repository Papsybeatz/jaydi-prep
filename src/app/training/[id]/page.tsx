import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import AudioLocked from "@/app/training/[id]/audio-locked";
import BottomPrompt from "@/app/training/[id]/bottom-prompt";
import ContinueGenerating from "@/app/training/[id]/continue-generating";
import EditLecture from "@/app/training/[id]/edit-lecture";
import LectureBody from "@/app/training/[id]/lecture-body";
import RegenerateTraining from "@/app/training/[id]/regenerate-training";
import StaleAudioNotice from "@/app/training/[id]/stale-audio-notice";
import SiteHeader from "@/components/site-header";
import TrainingContents from "@/components/training-contents";
import { isLegacyTruncatedLecture } from "@/lib/ai/legacyLecture";
import { LECTURE_SECTIONS } from "@/lib/ai/lectureSections";
import { getTraining } from "@/lib/db/trainings";
import { getAudioCredits, listPurchases } from "@/lib/db/purchases";
import { lastPurchasedTier } from "@/lib/billing/config";
import { isPaymentsConfigured } from "@/lib/billing/stripe";
import { getJobTitle } from "@/lib/jobTitle";
import { parseLectureHeadings } from "@/lib/lecture";
import { createTrainingAudioUrl } from "@/lib/storage/trainingAudio";
import { isNarrationStale } from "@/lib/trainings/audioStaleness";
import { SupabaseConfigurationError } from "@/lib/supabase/config";
import { getAuthenticatedUser } from "@/lib/supabase/server";
import styles from "./training.module.css";

export const dynamic = "force-dynamic";

export default async function TrainingPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ regenFailed?: string; regenError?: string }>;
}) {
  const { id } = await params;
  const { regenFailed, regenError } = await searchParams;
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
  // Rows created before sectional generation have a non-empty lectureText and
  // no per-section data. They still render, but the reader offers an explicit
  // rebuild rather than pretending the lecture is complete.
  const legacyLecture = isLegacyTruncatedLecture(training);
  // An edited lecture is complete by definition: saving clears `sections`, so
  // deriving missing sections from the map would offer to regenerate the text
  // the owner just wrote.
  const lectureEdited = Boolean(training.lectureEditedAt);
  const storedSections = training.sections ?? {};
  const missingSections =
    legacyLecture || lectureEdited
      ? []
      : LECTURE_SECTIONS.filter((section) => !storedSections[section.id]?.trim()).map(
          (section) => ({ id: section.id, title: section.title }),
        );
  // A 7-section lecture from before the 8th section lands here with exactly the
  // final section missing, so the continue affordance appends only that one and
  // the existing text is assembled unchanged around it.
  const missingFinalSection =
    missingSections.length === 1 &&
    missingSections[0].id === LECTURE_SECTIONS[LECTURE_SECTIONS.length - 1].id;

  // Audio made before the latest edit no longer describes the text. It is kept
  // (never deleted on save); the page just offers to re-narrate for one credit.
  const audioStale = isNarrationStale(training);

  // A regeneration that stopped partway refreshes the page with the failed
  // section id, so the continue-generating card can label its retry and keep
  // the partial lecture on screen instead of the old text.
  const failedSection = missingSections.find((section) => section.id === regenFailed);

  const audioUrl = training.audioPath
    ? await createTrainingAudioUrl(training.audioPath)
    : null;

  let credits = 0;
  let lastTierId: string | null = null;
  if ((!audioUrl || audioStale) && hasLecture) {
    try {
      credits = await getAudioCredits();
      const purchases = await listPurchases();
      lastTierId = lastPurchasedTier(purchases)?.id ?? null;
    } catch (error) {
      console.error("Could not read audio credits for the training page.", error);
    }
  }

  const jobTitle = getJobTitle(training.jobDescription);
  const paymentsReady = isPaymentsConfigured();
  const headings = hasLecture ? parseLectureHeadings(training.lectureText) : [];
  const contents = headings.filter((heading) => heading.inContents);

  return (
    <>
      <SiteHeader current="new" />
      <main className={styles.page}>
        <div className={styles.actions}>
          <Link className={styles.primaryAction} href="/">
            <span aria-hidden="true">←</span> Back to home
          </Link>
          <Link className={styles.secondaryAction} href="/history">
            Training history
          </Link>
        </div>

        <header className={styles.hero}>
          <p className={styles.eyebrow}>Interview training</p>
          <h1 className={styles.title}>{jobTitle}</h1>
          <p className={styles.meta}>
            Created{" "}
            <time dateTime={new Date(training.createdAt).toISOString()}>
              {new Date(training.createdAt).toLocaleString()}
            </time>
          </p>
        </header>

        <TrainingContents headings={contents} />

        {legacyLecture && <RegenerateTraining trainingId={training.id} />}

        {audioUrl ? (
          <section aria-label="Audio training" className={styles.audioPanel}>
            <p className={styles.audioLabel}>Audio narration</p>
            <audio controls preload="metadata" src={audioUrl}>
              Your browser does not support audio playback.
            </audio>
            <p className={styles.audioDownload}>
              {/*
                Playback stays on the signed URL for instant start; the download
                goes through our own route, because a browser ignores `download`
                on a cross-origin link and would save the storage UUID instead.
              */}
              <a href={`/api/train/${training.id}/audio`}>Download audio</a>
            </p>
          </section>
        ) : hasLecture ? (
          <div className={styles.audioSlot}>
            <AudioLocked
              trainingId={training.id}
              lectureText={training.lectureText}
              credits={credits}
              paymentsReady={paymentsReady}
              lastTierId={lastTierId}
            />
          </div>
        ) : null}

        {audioUrl && audioStale && (
          <StaleAudioNotice trainingId={training.id} credits={credits} />
        )}

        {hasLecture && (
          <EditLecture
            trainingId={training.id}
            lectureText={training.lectureText}
          />
        )}

        {hasLecture ? (
          <article className={styles.lecture} aria-label="Interview training lecture">
            <LectureBody lectureText={training.lectureText} />
          </article>
        ) : (
          <ContinueGenerating
            trainingId={training.id}
            missing={missingSections}
            initialFailedSectionId={failedSection?.id}
            initialError={failedSection ? regenError : undefined}
          />
        )}

        {hasLecture && !training.audioPath && (
          <BottomPrompt
            trainingId={training.id}
            credits={credits}
            hasAudio={Boolean(training.audioPath)}
            hasLecture={hasLecture}
            paymentsReady={paymentsReady}
            lastTierId={lastTierId}
          />
        )}

        {hasLecture && missingSections.length > 0 && (
          <>
            <p className={styles.progressNote}>
              {missingFinalSection
                ? `One section to add: “${missingSections[0].title}”. Your saved text is kept — this only appends the new final section.`
                : `${missingSections.length} of ${LECTURE_SECTIONS.length} sections are still to be written.`}
            </p>
            <ContinueGenerating
              trainingId={training.id}
              missing={missingSections}
              compact
              initialFailedSectionId={failedSection?.id}
              initialError={failedSection ? regenError : undefined}
            />
          </>
        )}

        <footer className={styles.pageFooter}>
          <Link className={styles.footerLink} href="/">
            Start a new training →
          </Link>
          <Link className={styles.footerLink} href="/history">
            All trainings
          </Link>
        </footer>
      </main>
    </>
  );
}
