import { synthesizeNarrationPart } from "@/lib/tts/narrationParts";
import { createNarrationDeps } from "@/lib/tts/narrationServer";

export const runtime = "nodejs";
export const maxDuration = 60;

/**
 * Narrate exactly one part. Already-stored parts are returned as cached, so
 * this endpoint is safe to retry and safe to double-click.
 */
export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  const { id } = await params;
  return synthesizeNarrationPart(id, request, createNarrationDeps());
}
