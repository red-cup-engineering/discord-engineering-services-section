import assert from "node:assert/strict";
import test from "node:test";
import {
  measureCommunityHealth,
  prepareCommunityFeedback,
  publicCommunityHealthProjection,
  publicFeedbackDisposition,
  transitionCommunityFeedback,
} from "../src/community-health.mjs";

const now = new Date("2026-08-29T21:00:00.000Z");
const counters = {
  eligibleNewcomers28d: 10, onboardingCompletions28d: 8, activatedNewcomers28d: 6,
  activeMembers28d: 20, returningMembers28d: 12, uniqueParticipants28d: 14, totalMessages28d: 180,
  moderatorMinutes28d: 90, openReports: 2, resolvedReports28d: 6,
  feedbackReceived28d: 5, feedbackAcknowledged28d: 5, feedbackClosed28d: 3,
};

test("community health measures member journeys from aggregate-only counters", () => {
  const measured = measureCommunityHealth(counters, { now });
  assert.deepEqual(measured.rates, {
    onboardingCompletion: 0.8, newcomerActivation: 0.75, returningParticipation: 0.6,
    participationBreadth: 0.7, feedbackAcknowledgement: 1, feedbackClosure: 0.6,
    moderatorMinutesPerResolvedReport: 15,
  });
  assert.equal(measured.privacy.discordIdentifiersRecorded, false);
  assert.equal("memberIds" in measured.counts, false);
});

test("public health suppresses small cohorts and invalid counters fail closed", () => {
  const measured = measureCommunityHealth({ ...counters, feedbackReceived28d: 3, feedbackAcknowledged28d: 2, feedbackClosed28d: 1 }, { now });
  const projected = publicCommunityHealthProjection(measured, { minimumCohort: 5 });
  assert.equal(projected.rates.feedbackAcknowledgement, null);
  assert.equal(projected.rates.onboardingCompletion, 0.8);
  assert.equal("counts" in projected, false);
  assert.throws(() => measureCommunityHealth({ ...counters, onboardingCompletions28d: 11 }, { now }), /cannot exceed/u);
  assert.throws(() => measureCommunityHealth({ ...counters, totalMessages28d: -1 }, { now }), /non-negative/u);
});

test("feedback is pseudonymous, human-triaged, and publishes member words only with consent", () => {
  const key = "a-private-test-key-with-at-least-thirty-two-characters";
  const item = prepareCommunityFeedback({ submissionId: "interaction-1", reporterId: "discord-user-42", category: "events", text: "Please offer one gathering at a Europe-friendly time.", consentToPublishQuote: false }, { pseudonymKey: key, now });
  assert.doesNotMatch(JSON.stringify(item), /discord-user-42/u);
  const acknowledged = transitionCommunityFeedback(item, { status: "acknowledged", note: "A community host is reviewing available times." }, { now: new Date("2026-08-30T01:00:00Z") });
  const planned = transitionCommunityFeedback(acknowledged, { status: "planned", note: "A Europe-friendly session is in the September plan." }, { now: new Date("2026-08-30T02:00:00Z") });
  const resolved = transitionCommunityFeedback(planned, { status: "resolved", note: "The September event now includes a Europe-friendly session." }, { now: new Date("2026-08-30T03:00:00Z") });
  const published = publicFeedbackDisposition(resolved);
  assert.equal("memberQuote" in published, false);
  assert.match(published.response, /September event/u);
  assert.throws(() => transitionCommunityFeedback(resolved, { status: "planned", note: "This must not reopen implicitly." }, { now }), /cannot transition/u);
});
