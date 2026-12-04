import assert from 'node:assert/strict';
import test from 'node:test';
import { deliverLifecyclePlan, milestoneEligibility, newcomerSnapshot, planReengagement, planWelcomes, privacyReceipt } from '../src/member-lifecycle.mjs';

const clock = (value = '2026-08-29T18:00:00.000Z') => ({ now: () => value });
const pseudonymKey = 'member-lifecycle-test-key-with-at-least-32-characters';
const member = (overrides = {}) => ({ id: 'member-1', joinedAt: '2026-08-01T18:00:00.000Z', contributionCount: 1, activeDays: 3, lastActiveAt: '2026-08-01T18:00:00.000Z', reengagementOptIn: true, timeZoneOffsetMinutes: 0, quietHours: { start: 22, end: 8 }, ...overrides });

test('newcomer snapshots exclude known and future members without retaining names', () => {
  const snapshot = newcomerSnapshot({ members: [member({ id: 'new', displayName: 'Do not retain' }), member({ id: 'known' }), member({ id: 'future', joinedAt: '2026-08-30T00:00:00.000Z' })], knownMemberIds: ['known'], clock: clock() });
  assert.deepEqual(snapshot.newcomers, [{ memberId: 'new', joinedAt: '2026-08-01T18:00:00.000Z' }]);
  assert.doesNotMatch(JSON.stringify(snapshot), /displayName|Do not retain/);
});

test('welcome planning and delivery are once-only with an injected transport', async () => {
  const snapshot = newcomerSnapshot({ members: [member()], clock: clock() });
  const plan = planWelcomes({ snapshot, pseudonymKey, clock: clock() });
  assert.deepEqual(plan.deliveries, [{ memberId: 'member-1', kind: 'welcome' }]);
  assert.equal(plan.receipts[0].action, 'welcome-planned');
  assert.deepEqual(planWelcomes({ snapshot, receipts: plan.receipts, pseudonymKey, clock: clock() }).deliveries, []);
  const delivered = [];
  const receipts = await deliverLifecyclePlan({ plan, transport: { deliver: async (delivery) => delivered.push(delivery) }, pseudonymKey, clock: clock() });
  assert.deepEqual(delivered, [{ memberId: 'member-1', kind: 'welcome' }]);
  assert.equal(receipts[0].action, 'welcome-delivered');
  assert.deepEqual(planWelcomes({ snapshot, receipts, pseudonymKey, clock: clock() }).deliveries, []);
});

test('milestones require completed participation and enough time in the community', () => {
  assert.deepEqual(milestoneEligibility(member(), { clock: clock() }), ['first-contribution', 'settled-participation']);
  assert.deepEqual(milestoneEligibility(member({ contributionCount: 0, activeDays: 2 }), { clock: clock() }), []);
  assert.deepEqual(milestoneEligibility(member({ joinedAt: '2026-08-28T18:00:00.000Z' }), { clock: clock() }), ['first-contribution']);
});

test('re-engagement requires opt-in, respects cooldown and quiet hours, and sends no automatic message', () => {
  const eligible = member();
  const noConsent = member({ id: 'no-consent', reengagementOptIn: false });
  const optedOut = member({ id: 'opted-out', reengagementOptOut: true });
  const quiet = member({ id: 'quiet', timeZoneOffsetMinutes: -7 * 60, quietHours: { start: 10, end: 13 } });
  const plan = planReengagement({ members: [eligible, noConsent, optedOut, quiet], pseudonymKey, clock: clock(), inactiveForDays: 14, cooldownDays: 30 });
  assert.deepEqual(plan.deliveries, [{ memberId: 'member-1', kind: 'reengagement' }]);
  const cooldown = [privacyReceipt({ memberId: 'member-1', action: 'reengagement-delivered', pseudonymKey, clock: clock('2026-08-10T18:00:00.000Z') })];
  assert.deepEqual(planReengagement({ members: [eligible], receipts: cooldown, pseudonymKey, clock: clock(), cooldownDays: 30 }).deliveries, []);
  assert.deepEqual(planReengagement({ members: [member({ timeZoneOffsetMinutes: undefined })], pseudonymKey, clock: clock() }).deliveries, []);
});

test('privacy-minimized receipts omit names, messages, channels, timezones, and activity content', () => {
  const receipt = privacyReceipt({ memberId: 'member-1', action: 'welcome-delivered', pseudonymKey, clock: clock() });
  assert.deepEqual(receipt.privacy.retained, ['memberPseudonym', 'action', 'recordedAt']);
  assert.deepEqual(receipt.privacy.omitted, ['memberId', 'displayName', 'messageText', 'channelId', 'timezone', 'activityContent']);
  for (const field of receipt.privacy.omitted) assert.equal(field in receipt, false);
  assert.doesNotMatch(JSON.stringify(receipt), /member-1|hello|private-message|secret-channel/);
});
