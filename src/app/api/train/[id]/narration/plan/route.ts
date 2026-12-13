import { planNarration } from "@/lib/tts/narrationParts";
import { createNarrationDeps } from "@/lib/tts/narrationServer";

export const runtime = "nodejs";
export const maxDuration = 60;

/**
 * Report how far a narration has got. Free and idempotent: the client calls it
 * to start, and again to resume after a failed part.
 */
export async function POST(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  const { id } = await params;
  return planNarration(id, createNarrationDeps());
}
