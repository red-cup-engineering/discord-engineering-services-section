import { createHmac } from 'node:crypto';

const DAY = 24 * 60 * 60 * 1000;

export function newcomerSnapshot({ members, knownMemberIds = [], clock }) {
  const observedAt = now(clock);
  const known = new Set(knownMemberIds);
  const newcomers = validMembers(members)
    .filter((member) => !known.has(member.id) && Date.parse(member.joinedAt) <= Date.parse(observedAt))
    .map(({ id, joinedAt }) => Object.freeze({ memberId: id, joinedAt }));
  return Object.freeze({ type: 'TTINewcomerSnapshot', version: 1, observedAt, newcomers });
}

export function planWelcomes({ snapshot, receipts = [], pseudonymKey, clock }) {
  assertSnapshot(snapshot);
  const welcomed = receiptMemberPseudonyms(receipts, ['welcome-planned', 'welcome-delivered']);
  const plannedAt = now(clock);
  const deliveries = snapshot.newcomers
    .filter(({ memberId }) => !welcomed.has(memberPseudonym(pseudonymKey, memberId)))
    .map(({ memberId }) => Object.freeze({ memberId, kind: 'welcome' }));
  return Object.freeze({
    type: 'TTIWelcomePlan',
    plannedAt,
    deliveries: Object.freeze(deliveries),
    receipts: Object.freeze(deliveries.map(({ memberId }) => privacyReceipt({ memberId, action: 'welcome-planned', pseudonymKey, clock: { now: () => plannedAt } }))),
  });
}

export function milestoneEligibility(member, { clock, minimumContributionCount = 1, minimumActiveDays = 3, minimumMembershipDays = 7 } = {}) {
  assertMember(member);
  const joined = Date.parse(member.joinedAt);
  const elapsed = Date.parse(now(clock)) - joined;
  if (!Number.isFinite(joined) || elapsed < 0) return Object.freeze([]);
  const milestones = [];
  if (integerAtLeast(member.contributionCount, minimumContributionCount)) milestones.push('first-contribution');
  if (elapsed >= minimumMembershipDays * DAY && integerAtLeast(member.activeDays, minimumActiveDays)) milestones.push('settled-participation');
  return Object.freeze(milestones);
}

export function planReengagement({ members, receipts = [], pseudonymKey, clock, inactiveForDays = 14, cooldownDays = 30 }) {
  const current = now(clock);
  const currentMs = Date.parse(current);
  const cooldownMs = cooldownDays * DAY;
  const lastSent = latestReceiptTimes(receipts, 'reengagement-delivered', currentMs);
  const deliveries = validMembers(members).flatMap((member) => {
    if (member.reengagementOptIn !== true || member.reengagementOptOut === true) return [];
    const lastActiveMs = Date.parse(member.lastActiveAt);
    if (!Number.isFinite(lastActiveMs) || currentMs - lastActiveMs < inactiveForDays * DAY) return [];
    if (isQuietHour(currentMs, member.timeZoneOffsetMinutes, member.quietHours)) return [];
    const previouslySent = lastSent.get(memberPseudonym(pseudonymKey, member.id));
    if (previouslySent !== undefined && currentMs - previouslySent < cooldownMs) return [];
    return [Object.freeze({ memberId: member.id, kind: 'reengagement' })];
  });
  return Object.freeze({ type: 'TTIReengagementPlan', plannedAt: current, deliveries: Object.freeze(deliveries) });
}

export async function deliverLifecyclePlan({ plan, transport, pseudonymKey, clock }) {
  if (!plan || !Array.isArray(plan.deliveries)) throw new TypeError('plan must contain deliveries');
  if (!transport || typeof transport.deliver !== 'function') throw new TypeError('transport.deliver must be injected');
  const receipts = [];
  for (const delivery of plan.deliveries) {
    await transport.deliver(Object.freeze({ memberId: delivery.memberId, kind: delivery.kind }));
    receipts.push(privacyReceipt({ memberId: delivery.memberId, action: `${delivery.kind}-delivered`, pseudonymKey, clock }));
  }
  return Object.freeze(receipts);
}

export function privacyReceipt({ memberId, action, milestone, pseudonymKey, clock }) {
  if (typeof memberId !== 'string' || !memberId) throw new TypeError('memberId is required');
  if (typeof action !== 'string' || !action) throw new TypeError('action is required');
  return Object.freeze({
    type: 'TTIMemberLifecycleReceipt',
    version: 1,
    recordedAt: now(clock),
    memberPseudonym: memberPseudonym(pseudonymKey, memberId),
    action,
    ...(milestone === undefined ? {} : { milestone }),
    privacy: Object.freeze({ retained: Object.freeze(['memberPseudonym', 'action', 'recordedAt']), omitted: Object.freeze(['memberId', 'displayName', 'messageText', 'channelId', 'timezone', 'activityContent']) }),
  });
}

function validMembers(members) {
  if (!Array.isArray(members)) throw new TypeError('members must be an array');
  const ids = new Set();
  return members.map((member) => {
    assertMember(member);
    if (ids.has(member.id)) throw new TypeError(`duplicate member id: ${member.id}`);
    ids.add(member.id);
    return member;
  });
}

function assertMember(member) {
  if (!member || typeof member !== 'object' || Array.isArray(member) || typeof member.id !== 'string' || !member.id || typeof member.joinedAt !== 'string') throw new TypeError('member needs an id and joinedAt');
}

function assertSnapshot(snapshot) {
  if (!snapshot || snapshot.type !== 'TTINewcomerSnapshot' || !Array.isArray(snapshot.newcomers)) throw new TypeError('newcomer snapshot is required');
}

function receiptMemberPseudonyms(receipts, actions) {
  if (!Array.isArray(receipts)) throw new TypeError('receipts must be an array');
  const allowed = new Set(Array.isArray(actions) ? actions : [actions]);
  return new Set(receipts.filter((receipt) => allowed.has(receipt?.action) && typeof receipt.memberPseudonym === 'string').map((receipt) => receipt.memberPseudonym));
}

function latestReceiptTimes(receipts, action, currentMs) {
  if (!Array.isArray(receipts)) throw new TypeError('receipts must be an array');
  const latest = new Map();
  for (const receipt of receipts) {
    if (receipt?.action !== action || typeof receipt.memberPseudonym !== 'string') continue;
    const recorded = Date.parse(receipt.recordedAt);
    if (!Number.isFinite(recorded) || recorded > currentMs) continue;
    if (recorded > (latest.get(receipt.memberPseudonym) ?? -Infinity)) latest.set(receipt.memberPseudonym, recorded);
  }
  return latest;
}

function isQuietHour(currentMs, offsetMinutes, quietHours) {
  if (!Number.isInteger(offsetMinutes) || offsetMinutes < -14 * 60 || offsetMinutes > 14 * 60 || !quietHours || !Number.isInteger(quietHours.start) || !Number.isInteger(quietHours.end) || quietHours.start < 0 || quietHours.start > 23 || quietHours.end < 0 || quietHours.end > 23) return true;
  const hour = new Date(currentMs + offsetMinutes * 60 * 1000).getUTCHours();
  if (quietHours.start === quietHours.end) return false;
  return quietHours.start < quietHours.end
    ? hour >= quietHours.start && hour < quietHours.end
    : hour >= quietHours.start || hour < quietHours.end;
}

function integerAtLeast(value, minimum) { return Number.isSafeInteger(value) && value >= minimum; }
function memberPseudonym(key, memberId) {
  if (typeof key !== 'string' || key.length < 32) throw new TypeError('pseudonymKey must contain at least 32 characters');
  return `urn:tti:member-lifecycle:${createHmac('sha256', key).update(`tti-member-lifecycle-v1\0${memberId}`, 'utf8').digest('hex')}`;
}
function now(clock) {
  if (!clock || typeof clock.now !== 'function') throw new TypeError('clock.now must be injected');
  const value = clock.now();
  if (typeof value !== 'string' || !Number.isFinite(Date.parse(value))) throw new TypeError('clock.now must return an ISO timestamp');
  return value;
}
