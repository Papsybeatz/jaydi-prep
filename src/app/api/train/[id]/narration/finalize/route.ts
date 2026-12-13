import { finalizeNarration } from "@/lib/tts/narrationParts";
import { createNarrationDeps } from "@/lib/tts/narrationServer";

export const runtime = "nodejs";
export const maxDuration = 60;

/**
 * Join the stored parts into the final MP3 and spend the single credit. Refuses
 * with 409 (and without charging) while any part is still missing.
 */
export async function POST(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  const { id } = await params;
  return finalizeNarration(id, createNarrationDeps());
}
