import "server-only";

import { createSupabaseServerClient } from "@/lib/supabase/server";

/**
 * Lecture audio lives in a private Supabase Storage bucket instead of the
 * database. Rows store the object path; playback uses short-lived signed URLs
 * so a training's audio is never publicly addressable.
 */
export const TRAINING_AUDIO_BUCKET = "training-audio";

const SIGNED_URL_TTL_SECONDS = 60 * 60;

export function trainingAudioPath(userId: string, trainingId: string): string {
  return `${userId}/${trainingId}.mp3`;
}

/**
 * Free previews live beside the paid narration but in their own object, so the
 * paid path (and its credit accounting) is untouched. The fixed name is the
 * cache: one teaser per user per training, however many times it is played.
 */
export function trainingTeaserPath(userId: string, trainingId: string): string {
  return `${userId}/${trainingId}-teaser.mp3`;
}

export async function uploadTrainingAudio(
  path: string,
  data: Buffer,
  contentType: string,
): Promise<void> {
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.storage
    .from(TRAINING_AUDIO_BUCKET)
    .upload(path, data, { contentType, upsert: true });

  if (error) {
    throw error;
  }
}

export async function createTrainingAudioUrl(
  path: string,
  ttlSeconds: number = SIGNED_URL_TTL_SECONDS,
): Promise<string | null> {
  if (!path) {
    return null;
  }

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.storage
    .from(TRAINING_AUDIO_BUCKET)
    .createSignedUrl(path, ttlSeconds);

  if (error) {
    console.error("Could not create a signed URL for training audio.", error);
    return null;
  }

  return data?.signedUrl ?? null;
}

export async function removeTrainingAudio(path: string): Promise<void> {
  if (!path) {
    return;
  }

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.storage.from(TRAINING_AUDIO_BUCKET).remove([path]);

  if (error) {
    console.error("Could not remove training audio.", error);
  }
}

/**
 * Whether an object already exists. Used by the teaser endpoint to answer a
 * repeat play from storage instead of paying the speech provider again.
 */
export async function trainingAudioObjectExists(path: string): Promise<boolean> {
  if (!path) {
    return false;
  }

  const separator = path.lastIndexOf("/");
  const folder = separator > 0 ? path.slice(0, separator) : "";
  const name = separator > 0 ? path.slice(separator + 1) : path;

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.storage
    .from(TRAINING_AUDIO_BUCKET)
    .list(folder, { search: name, limit: 100 });

  if (error) {
    throw error;
  }

  return (data ?? []).some((object) => object.name === name);
}
