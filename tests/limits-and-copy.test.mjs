import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";

const require = createRequire(import.meta.url);
const dist = process.env.JAYDI_TTS_TEST_DIST || "/tmp/jaydi-test-tts";

const {
  DEFAULT_LIMITS,
  LIMIT_ENV,
  LIMIT_WINDOW_MS,
  getLimit,
  evaluateLimit,
  countWithinWindow,
  windowStartIso,
  limitExceededBody,
  limitMessage,
} = require(`${dist}/lib/limits.js`);
const {
  PASS_TIERS,
  DEFAULT_TIER,
  findTierByCredits,
  lastPurchasedTier,
  buyAgainLabel,
} = require(`${dist}/lib/billing/config.js`);
const {
  PASSES_COMING_SOON_LINE,
  CHECKOUT_NOTE,
  WHY_FREE_PARAGRAPHS,
  FREE_FOREVER_BULLETS,
  getPricingCopy,
  tierCtaLabel,
} = require(`${dist}/app/pricing/pricing-copy.js`);
const {
  NARRATION_COMING_SOON_LINE,
  getAudioPanelModel,
} = require(`${dist}/app/training/[id]/audio-copy.js`);
const { getBottomPromptContent } = require(
  `${dist}/app/training/[id]/bottom-prompt-copy.js`,
);

const HOUR = 60 * 60 * 1000;
const NOW = Date.parse("2026-12-10T17:00:00.000Z");

function hoursAgo(hours) {
  return new Date(NOW - hours * HOUR).toISOString();
}

function restoreEnv() {
  for (const name of Object.values(LIMIT_ENV)) {
    delete process.env[name];
  }
}

test.afterEach(restoreEnv);

// --- limit helpers ----------------------------------------------------------

test("under the limit is allowed", () => {
  const decision = evaluateLimit({
    kind: "training",
    timestamps: [hoursAgo(1), hoursAgo(2), hoursAgo(3)],
    limit: 8,
    now: NOW,
  });
  assert.equal(decision.allowed, true);
  assert.equal(decision.limit, 8);
});

test("at the limit is blocked with a readable message and retryAfter", () => {
  const timestamps = Array.from({ length: 8 }, (_, index) => hoursAgo(index + 1));
  const decision = evaluateLimit({
    kind: "training",
    timestamps,
    limit: 8,
    now: NOW,
  });

  assert.equal(decision.allowed, false);
  assert.equal(decision.limit, 8);
  assert.ok(decision.retryAfter > 0);
  assert.match(
    decision.message,
    /^You have reached today's limit of 8 lectures\. It resets in \d+ hours?\.$/,
  );

  const body = limitExceededBody(decision);
  assert.deepEqual(Object.keys(body).sort(), ["error", "limit", "retryAfter"]);
  assert.equal(body.error, decision.message);
  assert.equal(body.retryAfter, decision.retryAfter);
});

test("zero rows is allowed even with a limit of one", () => {
  assert.equal(
    evaluateLimit({ kind: "regenerate", timestamps: [], limit: 1, now: NOW }).allowed,
    true,
  );
});

test("the 24-hour window excludes older rows", () => {
  const timestamps = [
    hoursAgo(25), // outside
    hoursAgo(24.5), // outside
    hoursAgo(23), // inside
    hoursAgo(0.5), // inside
  ];

  assert.equal(countWithinWindow(timestamps, NOW), 2);

  // Seven old rows plus two recent ones must not trip a limit of 8.
  const mostlyOld = [
    ...Array.from({ length: 7 }, (_, index) => hoursAgo(30 + index)),
    hoursAgo(2),
    hoursAgo(5),
  ];
  const decision = evaluateLimit({
    kind: "training",
    timestamps: mostlyOld,
    limit: 8,
    now: NOW,
  });
  assert.equal(decision.allowed, true);
});

test("rows exactly at the 24h boundary have rolled out", () => {
  assert.equal(countWithinWindow([hoursAgo(24)], NOW), 0);
});

test("retryAfter counts down to when the oldest row leaves the window", () => {
  const decision = evaluateLimit({
    kind: "training",
    timestamps: [hoursAgo(20), hoursAgo(1)],
    limit: 2,
    now: NOW,
  });
  assert.equal(decision.allowed, false);
  // The oldest in-window row is 20h old, so ~4h remain.
  assert.ok(
    Math.abs(decision.retryAfter - 4 * 3600) <= 5,
    `expected ~14400s, got ${decision.retryAfter}`,
  );
});

test("windowStartIso is exactly 24 hours before now", () => {
  assert.equal(
    Date.parse(windowStartIso(NOW)),
    NOW - LIMIT_WINDOW_MS,
  );
});

test("env vars override the defaults, invalid values fall back", () => {
  assert.equal(getLimit("training"), DEFAULT_LIMITS.training);
  assert.equal(getLimit("regenerate"), DEFAULT_LIMITS.regenerate);
  assert.equal(getLimit("teaser"), DEFAULT_LIMITS.teaser);

  process.env.DAILY_TRAINING_LIMIT = "2";
  process.env.DAILY_REGENERATE_LIMIT = "1";
  process.env.DAILY_TEASER_LIMIT = "40";

  assert.equal(getLimit("training"), 2);
  assert.equal(getLimit("regenerate"), 1);
  assert.equal(getLimit("teaser"), 40);

  // The override actually changes the decision.
  assert.equal(
    evaluateLimit({
      kind: "training",
      timestamps: [hoursAgo(1), hoursAgo(2)],
      limit: getLimit("training"),
      now: NOW,
    }).allowed,
    false,
  );

  process.env.DAILY_TRAINING_LIMIT = "not-a-number";
  assert.equal(getLimit("training"), DEFAULT_LIMITS.training);

  process.env.DAILY_TRAINING_LIMIT = "0";
  assert.equal(getLimit("training"), DEFAULT_LIMITS.training);
});

test("the message names the right thing for each cap", () => {
  assert.match(limitMessage("regenerate", 3, 3600), /3 lecture regenerations/);
  assert.match(limitMessage("teaser", 12, 3600), /12 audio previews/);
  assert.match(limitMessage("training", 1, 3600), /1 lecture\./);
});

// --- /pricing copy, payments off -------------------------------------------

test("payments off: pricing copy carries the calm coming-soon line and no Choose buttons", () => {
  const copy = getPricingCopy({ paymentsReady: false });

  assert.equal(copy.showPurchaseButtons, false);
  assert.equal(copy.passesNote, PASSES_COMING_SOON_LINE);
  assert.match(copy.passesNote, /coming soon/);

  const rendered = JSON.stringify(copy);
  assert.equal(rendered.includes("Choose"), false);
  assert.equal(rendered.includes("STRIPE_SECRET_KEY"), false);
  assert.equal(rendered.includes("not configured on this deployment"), false);
});

test("payments on: pricing copy keeps the paid variant", () => {
  const copy = getPricingCopy({ paymentsReady: true });

  assert.equal(copy.showPurchaseButtons, true);
  assert.equal(copy.passesNote, CHECKOUT_NOTE);
  assert.equal(JSON.stringify(copy).includes("coming soon"), false);
  assert.equal(tierCtaLabel("Three interviews"), "Choose Three interviews");
});

test("the revised /pricing wording is exact", () => {
  assert.ok(
    FREE_FOREVER_BULLETS.includes(
      "A free 3-minute audio preview of any lecture — the real narration, not a robot voice.",
    ),
  );
  assert.equal(
    FREE_FOREVER_BULLETS.includes("A 30-second audio preview of any lecture."),
    false,
  );

  assert.equal(
    WHY_FREE_PARAGRAPHS[0],
    "A chat window will give you something similar. Jaydi gives you the structured lecture — for free. Genuinely, not as a teaser.",
  );
  assert.match(
    WHY_FREE_PARAGRAPHS[1],
    /the tailor-made lecture you can play on repeat until the interview, offline, without scrolling\./,
  );
});

// --- training page prompt models -------------------------------------------

test("payments off: the training audio panel has no purchase CTA and no credit count", () => {
  const model = getAudioPanelModel({ paymentsReady: false, credits: 0 });

  assert.equal(model.variant, "comingSoon");
  assert.equal(model.showPurchaseCta, false);
  assert.equal(model.showCreditCount, false);
  assert.equal(model.purchaseLabel, null);
  assert.equal(model.body, NARRATION_COMING_SOON_LINE);
  assert.match(model.body, /coming soon/);
  assert.equal(JSON.stringify(model).includes("Unlock"), false);
  assert.equal(JSON.stringify(model).includes("Narrate this lecture"), false);
});

test("payments on: the training audio panel keeps the paid variant", () => {
  const model = getAudioPanelModel({ paymentsReady: true, credits: 0 });

  assert.equal(model.variant, "buy");
  assert.equal(model.showPurchaseCta, true);
  assert.match(model.purchaseLabel, /^Unlock /);
});

test("a credit still narrates a lecture, payments configured or not", () => {
  const off = getAudioPanelModel({ paymentsReady: false, credits: 2 });
  assert.equal(off.variant, "narrate");
  assert.equal(off.showPurchaseCta, false);
  assert.equal(off.showCreditCount, true);
});

test("payments off: the closing prompt returns no purchase CTA", () => {
  const content = getBottomPromptContent({
    hasAudio: false,
    hasLecture: true,
    credits: 0,
    paymentsReady: false,
  });

  assert.ok(content);
  assert.equal(content.variant, "comingSoon");
  assert.equal(content.cta, "");
  assert.equal(content.body, NARRATION_COMING_SOON_LINE);
  assert.equal(JSON.stringify(content).includes("Unlock"), false);
});

test("payments on: the closing prompt still sells the paid variant", () => {
  const content = getBottomPromptContent({
    hasAudio: false,
    hasLecture: true,
    credits: 0,
    paymentsReady: true,
  });

  assert.equal(content.variant, "buy");
  assert.match(content.cta, /^Unlock /);
});

// --- teaser budget ----------------------------------------------------------

function teaserDeps({ budget, synthesized }) {
  return {
    getUser: async () => ({ id: "user-1" }),
    getTraining: async () => ({
      id: "11111111-1111-4111-8111-111111111111",
      lectureText: "Sentence one. Sentence two. Sentence three.",
    }),
    teaserPath: () => "u/t-teaser.mp3",
    isConfigured: () => true,
    synthesize: async () => {
      if (synthesized) synthesized.push(1);
      return { data: Buffer.from([1, 2, 3]), contentType: "audio/mpeg" };
    },
    store: {
      exists: async () => false,
      createUrl: async () => "https://example.test/a.mp3",
      upload: async () => {},
    },
    checkTeaserBudget: budget,
  };
}

test("teaser synthesis is refused with 429 when the daily teaser budget is spent", async () => {
  const { handleTeaser } = require(`${dist}/lib/tts/teaser.js`);
  const synthesized = [];
  const response = await handleTeaser(
    "11111111-1111-4111-8111-111111111111",
    teaserDeps({
      budget: async () => ({
        allowed: false,
        limit: 12,
        retryAfter: 3600,
        message: "You have reached today's limit of 12 audio previews. It resets in 1 hour.",
      }),
      synthesized,
    }),
  );

  assert.equal(response.status, 429);
  const body = await response.json();
  assert.equal(body.configured, true);
  assert.equal(body.limit, 12);
  assert.equal(body.retryAfter, 3600);
  assert.match(body.error, /limit of 12 audio previews/);
  assert.equal(synthesized.length, 0, "no provider call when the cap is hit");
});

test("a cached teaser is served without consulting the budget", async () => {
  const { handleTeaser } = require(`${dist}/lib/tts/teaser.js`);
  let checked = 0;
  const deps = teaserDeps({
    budget: async () => {
      checked += 1;
      return { allowed: false, limit: 0, retryAfter: 1, message: "no" };
    },
  });
  deps.store.exists = async () => true;

  const response = await handleTeaser("11111111-1111-4111-8111-111111111111", deps);
  assert.equal(response.status, 200);
  assert.equal(checked, 0);
});


// --- last purchased tier and re-purchase copy -------------------------------

test("findTierByCredits maps 1/3/6 to the three tiers and rejects unknown values", () => {
  assert.equal(findTierByCredits(1)?.id, "single");
  assert.equal(findTierByCredits(3)?.id, "search");
  assert.equal(findTierByCredits(6)?.id, "extended");
  assert.equal(findTierByCredits(0), null);
  assert.equal(findTierByCredits(2), null);
  assert.equal(findTierByCredits(9), null);
});

test("lastPurchasedTier picks the newest matching purchase and skips unknown grants", () => {
  assert.equal(
    lastPurchasedTier([
      { credits_granted: 6 },
      { credits_granted: 3 },
      { credits_granted: 1 },
    ])?.id,
    "extended",
  );
  // A newer non-tier grant (e.g. a test grant of 2 credits) is skipped.
  assert.equal(
    lastPurchasedTier([
      { credits_granted: 2 },
      { credits_granted: 6 },
      { credits_granted: 1 },
    ])?.id,
    "extended",
  );
  assert.equal(lastPurchasedTier([{ credits_granted: 2 }]), null);
  assert.equal(lastPurchasedTier([]), null);
});

test("the third-tier tagline is the owner's exact wording", () => {
  const extended = PASS_TIERS.find((tier) => tier.id === "extended");
  assert.ok(extended);
  assert.equal(extended.tagline, "More for less, till you land your dream job.");
});

test("no credits + last tier offers Buy again with that pass", () => {
  const model = getAudioPanelModel({
    paymentsReady: true,
    credits: 0,
    lastTierId: "extended",
  });
  assert.equal(model.variant, "buy");
  assert.equal(model.purchasePassId, "extended");
  assert.equal(model.purchaseLabel, "Buy again — 6 narrations — $49");

  const content = getBottomPromptContent({
    hasAudio: false,
    hasLecture: true,
    credits: 0,
    paymentsReady: true,
    lastTierId: "extended",
  });
  assert.equal(content.variant, "buy");
  assert.equal(content.passId, "extended");
  assert.equal(content.cta, "Buy again — 6 narrations — $49");
});

test("no credits + no history keeps the default tier purchase", () => {
  const model = getAudioPanelModel({ paymentsReady: true, credits: 0 });
  assert.equal(model.variant, "buy");
  assert.equal(model.purchasePassId, DEFAULT_TIER.id);
  assert.equal(model.purchaseLabel, "Unlock 3 audio narrations — $29");

  const content = getBottomPromptContent({
    hasAudio: false,
    hasLecture: true,
    credits: 0,
    paymentsReady: true,
  });
  assert.equal(content.variant, "buy");
  assert.equal(content.passId, DEFAULT_TIER.id);
  assert.equal(content.cta, "Unlock 3 audio narrations — $29");
});

test("pricing card CTA says Buy again only for the last purchased tier", () => {
  assert.equal(tierCtaLabel("Six interviews", true), "Buy again");
  assert.equal(tierCtaLabel("Six interviews", false), "Choose Six interviews");
  assert.equal(tierCtaLabel("One interview"), "Choose One interview");
  assert.equal(buyAgainLabel(findTierByCredits(1)), "Buy again — 1 narration — $14");
});
