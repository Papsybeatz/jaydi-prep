/**
 * First-party product events.
 *
 * The question these answer is narrow and important: do people hear the free
 * teaser and decide not to buy, or do they never press play at all? That does
 * not justify a third-party analytics vendor, so events land in our own table
 * under the same row-level security as everything else.
 */

import { reportError } from "../monitoring";

export const ANALYTICS_EVENTS = [
  "teaser_play",
  "teaser_complete",
  "buy_prompt_view",
  "buy_prompt_click",
  "purchase_complete",
  // Recorded server-side: a regeneration began (also the counter behind the
  // daily regenerate cap) and a teaser was synthesized (the teaser cap).
  "regenerate_started",
  "teaser_generated",
] as const;

export type AnalyticsEventName = (typeof ANALYTICS_EVENTS)[number];

export function isAnalyticsEventName(value: unknown): value is AnalyticsEventName {
  return (
    typeof value === "string" &&
    (ANALYTICS_EVENTS as readonly string[]).includes(value)
  );
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_METADATA_CHARS = 4096;

export type AnalyticsRow = {
  user_id: string;
  training_id: string | null;
  event: AnalyticsEventName;
  metadata: Record<string, unknown>;
};

export type AnalyticsDeps = {
  getUser(): Promise<{ id: string } | null>;
  insert(row: AnalyticsRow): Promise<void>;
};

const json = (body: unknown, status: number): Response =>
  Response.json(body, { status });

export async function handleAnalyticsEvent(
  request: Request,
  deps: AnalyticsDeps,
): Promise<Response> {
  try {
    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return json({ error: "Expected a JSON body." }, 400);
    }

    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return json({ error: "Expected a JSON object." }, 400);
    }

    const { event, trainingId, metadata } = body as {
      event?: unknown;
      trainingId?: unknown;
      metadata?: unknown;
    };

    if (!isAnalyticsEventName(event)) {
      return json({ error: "Unknown event name." }, 400);
    }

    if (trainingId !== undefined && trainingId !== null) {
      if (typeof trainingId !== "string" || !UUID.test(trainingId)) {
        return json({ error: "trainingId must be a UUID." }, 400);
      }
    }

    let safeMetadata: Record<string, unknown> = {};
    if (metadata !== undefined && metadata !== null) {
      if (typeof metadata !== "object" || Array.isArray(metadata)) {
        return json({ error: "metadata must be an object." }, 400);
      }
      if (JSON.stringify(metadata).length > MAX_METADATA_CHARS) {
        return json({ error: "metadata is too large." }, 400);
      }
      safeMetadata = metadata as Record<string, unknown>;
    }

    let user: { id: string } | null;
    try {
      user = await deps.getUser();
    } catch (error) {
      await reportError("Could not validate session for an analytics event.", error, {
        area: "api/events",
      });
      return json({ error: "Could not verify your session." }, 500);
    }
    if (!user) {
      return json({ error: "Sign in to record this event." }, 401);
    }

    try {
      await deps.insert({
        user_id: user.id,
        training_id: typeof trainingId === "string" ? trainingId : null,
        event,
        metadata: safeMetadata,
      });
    } catch (error) {
      await reportError("Could not record an analytics event.", error, {
        area: "api/events",
      });
      return json({ error: "Could not record the event." }, 500);
    }

    return new Response(null, { status: 204 });
  } catch (error) {
    await reportError("Unexpected analytics event failure.", error, {
      area: "api/events",
    });
    return json({ error: "Could not record the event." }, 500);
  }
}
