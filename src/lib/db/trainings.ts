import { createSupabaseServerClient } from "@/lib/supabase/server";

export type Training = {
  id: string;
  user_id: string | null;
  resume: string;
  jobDescription: string;
  lectureText: string;
  /** Section bodies keyed by section id; null on rows created before sectional generation. */
  sections: Record<string, string> | null;
  audioPath: string;
  createdAt: string;
  /** When the owner last hand-edited lectureText; null on machine-written rows. */
  lectureEditedAt: string | null;
  /** When the current audio was finalised; null on audio from before this column. */
  audioGeneratedAt: string | null;
};

export type NewTraining = {
  resume: string;
  jobDescription: string;
  lectureText: string;
  sections?: Record<string, string> | null;
  audioPath: string;
};

export async function saveTraining(
  training: NewTraining,
  userId: string,
): Promise<Training> {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase
    .from("trainings")
    .insert({ ...training, sections: training.sections ?? null, user_id: userId })
    .select("*")
    .single();

  if (error) {
    throw error;
  }
  if (!data) {
    throw new Error("Supabase did not return the saved training.");
  }

  return data;
}

export async function setTrainingSections(
  id: string,
  userId: string,
  sections: Record<string, string>,
  lectureText: string,
): Promise<void> {
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase
    .from("trainings")
    .update({ sections, lectureText })
    .eq("id", id)
    .eq("user_id", userId);

  if (error) {
    throw error;
  }
}

/**
 * Clear a training's lecture text and stored sections so it can be rebuilt by
 * the current sectional pipeline. Only that user's row is touched (RLS plus an
 * explicit user_id filter), and repeating the call is harmless: the row keeps
 * existing with the same empty state.
 */
export async function resetTrainingForRegeneration(
  id: string,
  userId: string,
): Promise<void> {
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase
    .from("trainings")
    .update({ sections: {}, lectureText: "" })
    .eq("id", id)
    .eq("user_id", userId);

  if (error) {
    throw error;
  }
}

/**
 * Save a hand-edited lecture. Clearing `sections` is deliberate: the stored
 * section map describes the machine-written text and would otherwise be
 * re-appended over the edit by a later section write. The stamp is what marks
 * the row complete — no model or speech call happens here.
 */
export async function setTrainingLectureText(
  id: string,
  userId: string,
  lectureText: string,
): Promise<string> {
  const supabase = await createSupabaseServerClient();
  const lectureEditedAt = new Date().toISOString();
  const { error } = await supabase
    .from("trainings")
    .update({ lectureText, sections: {}, lectureEditedAt })
    .eq("id", id)
    .eq("user_id", userId);

  if (error) {
    throw error;
  }

  return lectureEditedAt;
}

/** Stamp the final narration so staleness can be compared against an edit. */
export async function setTrainingAudioGeneratedAt(
  id: string,
  userId: string,
  audioGeneratedAt: string,
): Promise<void> {
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase
    .from("trainings")
    .update({ audioGeneratedAt })
    .eq("id", id)
    .eq("user_id", userId);

  if (error) {
    throw error;
  }
}

export async function setTrainingAudioPath(
  id: string,
  userId: string,
  audioPath: string,
): Promise<void> {
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase
    .from("trainings")
    .update({ audioPath })
    .eq("id", id)
    .eq("user_id", userId);

  if (error) {
    throw error;
  }
}

export async function listTrainings(userId: string): Promise<Training[]> {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase
    .from("trainings")
    .select("*")
    .eq("user_id", userId)
    .order("createdAt", { ascending: false });

  if (error) {
    throw error;
  }
  if (!data) {
    throw new Error("Supabase did not return the training history.");
  }

  return data;
}

export async function getTraining(
  id: string,
  userId: string,
): Promise<Training | null> {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase
    .from("trainings")
    .select("*")
    .eq("id", id)
    .eq("user_id", userId)
    .maybeSingle();

  if (error) {
    throw error;
  }

  return data;
}

/**
 * Creation timestamps for this user's trainings inside the rolling limit
 * window. Row-level security restricts the result to the signed-in owner, so
 * the count can never see another account's rows.
 */
export async function recentTrainingTimestamps(
  userId: string,
  sinceIso: string,
): Promise<string[]> {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase
    .from("trainings")
    .select("createdAt")
    .eq("user_id", userId)
    .gte("createdAt", sinceIso);

  if (error) {
    throw error;
  }

  return (data ?? [])
    .map((row) => row.createdAt)
    .filter((value): value is string => typeof value === "string" && value.length > 0);
}
