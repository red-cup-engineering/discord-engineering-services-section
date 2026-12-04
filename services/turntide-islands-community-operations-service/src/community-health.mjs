import { createHmac } from "node:crypto";

const STATUS = new Set(["new", "acknowledged", "planned", "declined", "resolved"]);
const CATEGORY = new Set(["onboarding", "channels", "events", "moderation", "accessibility", "zelo", "knowledge", "other"]);

function count(value, name) {
  if (!Number.isSafeInteger(value) || value < 0) throw new TypeError(`${name} must be a non-negative safe integer`);
  return value;
}

function rate(numerator, denominator) {
  return denominator === 0 ? null : Number((numerator / denominator).toFixed(4));
}

/**
 * Measure the member journey from already-aggregated counters. Raw Discord
 * identities and message bodies are intentionally outside this boundary.
 */
export function measureCommunityHealth(input, options = {}) {
  const recordedAt = (options.now ?? new Date()).toISOString();
  const values = Object.fromEntries(Object.entries(input).map(([name, value]) => [name, count(value, name)]));
  const required = [
    "eligibleNewcomers28d", "onboardingCompletions28d", "activatedNewcomers28d",
    "activeMembers28d", "returningMembers28d", "uniqueParticipants28d", "totalMessages28d",
    "moderatorMinutes28d", "openReports", "resolvedReports28d",
    "feedbackReceived28d", "feedbackAcknowledged28d", "feedbackClosed28d",
  ];
  for (const name of required) if (!(name in values)) throw new TypeError(`${name} is required`);
  const bounded = [
    ["onboardingCompletions28d", "eligibleNewcomers28d"],
    ["activatedNewcomers28d", "onboardingCompletions28d"],
    ["returningMembers28d", "activeMembers28d"],
    ["uniqueParticipants28d", "activeMembers28d"],
    ["feedbackAcknowledged28d", "feedbackReceived28d"],
    ["feedbackClosed28d", "feedbackReceived28d"],
  ];
  for (const [part, whole] of bounded) if (values[part] > values[whole]) throw new TypeError(`${part} cannot exceed ${whole}`);
  return Object.freeze({
    type: "TTICommunityHealthMeasurement",
    version: 1,
    recordedAt,
    windowDays: 28,
    privacy: Object.freeze({ discordIdentifiersRecorded: false, messageBodiesRecorded: false, aggregateCountersOnly: true }),
    counts: Object.freeze(values),
    rates: Object.freeze({
      onboardingCompletion: rate(values.onboardingCompletions28d, values.eligibleNewcomers28d),
      newcomerActivation: rate(values.activatedNewcomers28d, values.onboardingCompletions28d),
      returningParticipation: rate(values.returningMembers28d, values.activeMembers28d),
      participationBreadth: rate(values.uniqueParticipants28d, values.activeMembers28d),
      feedbackAcknowledgement: rate(values.feedbackAcknowledged28d, values.feedbackReceived28d),
      feedbackClosure: rate(values.feedbackClosed28d, values.feedbackReceived28d),
      moderatorMinutesPerResolvedReport: rate(values.moderatorMinutes28d, values.resolvedReports28d),
    }),
  });
}

/** Suppress small cohorts before a health measurement leaves staff context. */
export function publicCommunityHealthProjection(measurement, options = {}) {
  if (measurement?.type !== "TTICommunityHealthMeasurement") throw new TypeError("community health measurement is required");
  const minimumCohort = count(options.minimumCohort ?? 5, "minimumCohort");
  const cohorts = {
    onboardingCompletion: measurement.counts.eligibleNewcomers28d,
    newcomerActivation: measurement.counts.onboardingCompletions28d,
    returningParticipation: measurement.counts.activeMembers28d,
    participationBreadth: measurement.counts.activeMembers28d,
    feedbackAcknowledgement: measurement.counts.feedbackReceived28d,
    feedbackClosure: measurement.counts.feedbackReceived28d,
    moderatorMinutesPerResolvedReport: measurement.counts.resolvedReports28d,
  };
  return Object.freeze({
    type: "TTIPublicCommunityHealthProjection",
    version: 1,
    recordedAt: measurement.recordedAt,
    windowDays: measurement.windowDays,
    minimumCohort,
    rates: Object.freeze(Object.fromEntries(Object.entries(measurement.rates).map(([name, value]) => [name, cohorts[name] < minimumCohort ? null : value]))),
    suppression: "A null rate means the denominator was zero or below the declared minimum cohort; no small-cohort count is published.",
  });
}

function pseudonym(key, scope, value) {
  if (typeof key !== "string" || key.length < 32) throw new TypeError("feedback pseudonym key must contain at least 32 characters");
  return createHmac("sha256", key).update(`${scope}\0${value}`, "utf8").digest("hex");
}

export function prepareCommunityFeedback(input, options = {}) {
  if (!CATEGORY.has(input.category)) throw new TypeError("feedback category is not supported");
  const text = String(input.text ?? "").trim();
  if (text.length < 20 || text.length > 1000) throw new TypeError("feedback text must contain 20 through 1000 characters");
  if (typeof input.reporterId !== "string" || input.reporterId === "") throw new TypeError("reporterId is required for private deduplication");
  const recordedAt = (options.now ?? new Date()).toISOString();
  const reporter = `urn:tti:feedback-reporter:${pseudonym(options.pseudonymKey, "tti-community-feedback-v1", input.reporterId)}`;
  const id = `urn:tti:community-feedback:${pseudonym(options.pseudonymKey, "tti-community-feedback-item-v1", `${input.submissionId}\0${input.reporterId}`)}`;
  return Object.freeze({
    type: "TTICommunityFeedbackItem",
    version: 1,
    id,
    recordedAt,
    category: input.category,
    text,
    reporter,
    status: "new",
    consentToPublishQuote: input.consentToPublishQuote === true,
    privacy: Object.freeze({ discordIdentifierRecorded: false, sourceMessageBodyImported: false, publicByDefault: false }),
    history: Object.freeze([{ status: "new", recordedAt, note: "Feedback received for human triage." }]),
  });
}

export function transitionCommunityFeedback(item, transition, options = {}) {
  if (item?.type !== "TTICommunityFeedbackItem" || !STATUS.has(item.status)) throw new TypeError("community feedback item is required");
  if (!STATUS.has(transition.status) || transition.status === "new") throw new TypeError("feedback transition status is not supported");
  const allowed = {
    new: new Set(["acknowledged", "declined"]),
    acknowledged: new Set(["planned", "declined", "resolved"]),
    planned: new Set(["resolved", "declined"]),
    declined: new Set(),
    resolved: new Set(),
  };
  if (!allowed[item.status].has(transition.status)) throw new TypeError(`feedback cannot transition from ${item.status} to ${transition.status}`);
  const note = String(transition.note ?? "").trim();
  if (note.length < 10 || note.length > 500) throw new TypeError("feedback transition note must contain 10 through 500 characters");
  const recordedAt = (options.now ?? new Date()).toISOString();
  return Object.freeze({
    ...item,
    status: transition.status,
    history: Object.freeze([...item.history, Object.freeze({ status: transition.status, recordedAt, note })]),
  });
}

export function publicFeedbackDisposition(item) {
  if (item?.type !== "TTICommunityFeedbackItem" || !["declined", "resolved"].includes(item.status)) throw new TypeError("terminal feedback item is required");
  const latest = item.history.at(-1);
  return Object.freeze({
    type: "TTIPublicFeedbackDisposition",
    version: 1,
    id: item.id,
    category: item.category,
    status: item.status,
    response: latest.note,
    ...(item.consentToPublishQuote ? { memberQuote: item.text } : {}),
    reporterIdentityPublished: false,
  });
}
