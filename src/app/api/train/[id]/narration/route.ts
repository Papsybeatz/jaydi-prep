export const runtime = "nodejs";

/**
 * The old single-shot endpoint is retired rather than kept as a fallback.
 *
 * Narration is five speech requests for a full lecture, which cannot fit in
 * one 60s invocation — that is exactly the bug this replaces. Keeping a
 * short-lecture-only wrapper here would leave two charging paths (and two
 * places to get the refund discipline wrong) for the client to choose
 * between. One path for every lecture length is simpler and safer, and the
 * multi-request flow also handles one- and two-part lectures correctly.
 */
export async function POST(): Promise<Response> {
  return Response.json(
    {
      error:
        "Narration now runs in parts. Use the plan, part and finalize endpoints.",
      useParts: true,
      plan: "/api/train/[id]/narration/plan",
      part: "/api/train/[id]/narration/part",
      finalize: "/api/train/[id]/narration/finalize",
    },
    { status: 410 },
  );
}
