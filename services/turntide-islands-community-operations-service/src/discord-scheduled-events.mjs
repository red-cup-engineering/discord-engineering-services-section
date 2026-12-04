/**
 * Discord scheduled-event lifecycle.  The caller supplies the REST boundary;
 * this module never reads credentials, schedules timers, or sends reminders.
 */

const DISCORD_EVENT_STATUS = Object.freeze({ scheduled: 1, active: 2, completed: 3, cancelled: 4 });
const DEFAULT_REMINDER_OFFSETS_MS = Object.freeze([7 * 24 * 60 * 60 * 1000, 24 * 60 * 60 * 1000, 60 * 60 * 1000]);

export function createEventLifecycleState() {
  return { byIdempotencyKey: new Map(), byDiscordEventId: new Map() };
}

export function eventConfiguration(input) {
  if (input === null || typeof input !== "object" || Array.isArray(input)) throw new TypeError("event configuration must be an object");
  const required = ["id", "guildId", "channelId", "title", "organizerId", "startAt", "endAt"];
  for (const key of required) if (typeof input[key] !== "string" || input[key].trim() === "") throw new TypeError(`event configuration requires ${key}`);
  const startAt = isoInstant(input.startAt, "startAt"), endAt = isoInstant(input.endAt, "endAt");
  if (Date.parse(endAt) <= Date.parse(startAt)) throw new TypeError("event endAt must be after startAt");
  const description = input.description === undefined ? undefined : boundedText(input.description, "description", 1000);
  return Object.freeze({ id: input.id, guildId: input.guildId, channelId: input.channelId, title: boundedText(input.title, "title", 100), organizerId: input.organizerId, startAt, endAt, ...(description === undefined ? {} : { description }), privacy: Object.freeze({ automaticReminderDelivery: false, organizerOwnsCommunication: true }) });
}

export async function createScheduledEvent({ discord, state = createEventLifecycleState(), event, idempotencyKey, recordedAt = new Date().toISOString() } = {}) {
  requireDiscord(discord); const configuration = eventConfiguration(event);
  if (typeof idempotencyKey !== "string" || idempotencyKey.trim() === "") throw new TypeError("scheduled-event creation requires an idempotencyKey");
  const prior = state.byIdempotencyKey.get(idempotencyKey);
  if (prior) return Object.freeze({ ...prior, idempotent: true });
  const body = discordEventPayload(configuration);
  const created = await discord.request({ method: "POST", path: `/guilds/${configuration.guildId}/scheduled-events`, body });
  const discordEvent = normalizeDiscordEvent(created, configuration.guildId);
  const receipt = Object.freeze({ type: "TTIDiscordScheduledEventReceipt", version: 1, status: "created", recordedAt: isoInstant(recordedAt, "recordedAt"), idempotencyKey, event: configuration, discordEvent, organizerOwnership: "human-organizer-required", automaticReminderDelivery: false, idempotent: false });
  state.byIdempotencyKey.set(idempotencyKey, receipt); state.byDiscordEventId.set(discordEvent.id, receipt);
  return receipt;
}

export async function listUpcomingScheduledEvents({ discord, guildId, now = new Date().toISOString() } = {}) {
  requireDiscord(discord); assertIdentifier(guildId, "guildId"); const nowMs = Date.parse(isoInstant(now, "now"));
  const rows = await discord.request({ method: "GET", path: `/guilds/${guildId}/scheduled-events?with_user_count=true` });
  if (!Array.isArray(rows)) throw new TypeError("Discord scheduled-event list must be an array");
  return Object.freeze(rows.map((row) => normalizeDiscordEvent(row, guildId)).filter((event) => event.status === "scheduled" && Date.parse(event.startAt) >= nowMs).sort((left, right) => left.startAt.localeCompare(right.startAt)));
}

export async function updateScheduledEvent({ discord, state = createEventLifecycleState(), guildId, discordEventId, update, recordedAt = new Date().toISOString() } = {}) {
  requireDiscord(discord); assertIdentifier(guildId, "guildId"); assertIdentifier(discordEventId, "discordEventId");
  const body = updatePayload(update); const changed = await discord.request({ method: "PATCH", path: `/guilds/${guildId}/scheduled-events/${discordEventId}`, body });
  const discordEvent = normalizeDiscordEvent(changed, guildId); const receipt = Object.freeze({ type: "TTIDiscordScheduledEventReceipt", version: 1, status: "updated", recordedAt: isoInstant(recordedAt, "recordedAt"), discordEvent, update: body, organizerOwnership: "human-organizer-required", automaticReminderDelivery: false });
  state.byDiscordEventId.set(discordEvent.id, receipt); return receipt;
}

export async function cancelScheduledEvent(options = {}) {
  return updateScheduledEvent({ ...options, update: { ...(options.update ?? {}), status: DISCORD_EVENT_STATUS.cancelled } }).then((receipt) => Object.freeze({ ...receipt, status: "cancelled" }));
}

export async function observeRsvpCount({ discord, guildId, discordEventId, observedAt = new Date().toISOString() } = {}) {
  requireDiscord(discord); assertIdentifier(guildId, "guildId"); assertIdentifier(discordEventId, "discordEventId");
  const event = normalizeDiscordEvent(await discord.request({ method: "GET", path: `/guilds/${guildId}/scheduled-events/${discordEventId}?with_user_count=true` }), guildId);
  if (!Number.isSafeInteger(event.rsvpCount) || event.rsvpCount < 0) throw new TypeError("Discord event user_count must be a nonnegative integer");
  return Object.freeze({ type: "TTIDiscordScheduledEventRsvpObservation", version: 1, observedAt: isoInstant(observedAt, "observedAt"), guildId, discordEventId: event.id, rsvpCount: event.rsvpCount, memberIdentitiesRetained: false });
}

export function planEventReminders({ event, now = new Date().toISOString(), offsetsMs = DEFAULT_REMINDER_OFFSETS_MS } = {}) {
  const configuration = eventConfiguration(event), nowMs = Date.parse(isoInstant(now, "now"));
  if (!Array.isArray(offsetsMs) || offsetsMs.some((value) => !Number.isSafeInteger(value) || value <= 0)) throw new TypeError("reminder offsets must be positive integer milliseconds");
  const reminders = [...new Set(offsetsMs)].sort((a, b) => b - a).map((offsetMs) => ({ sendAt: new Date(Date.parse(configuration.startAt) - offsetMs).toISOString(), offsetMs })).filter((reminder) => Date.parse(reminder.sendAt) > nowMs);
  return Object.freeze({ type: "TTIDiscordScheduledEventReminderPlan", version: 1, eventId: configuration.id, organizerId: configuration.organizerId, reminders: Object.freeze(reminders.map((reminder) => Object.freeze({ ...reminder, delivery: "human-organizer-review-required", automaticDelivery: false }))), automaticDelivery: false, mentionsAllowed: false });
}

export async function closeoutScheduledEvent(options = {}) {
  return updateScheduledEvent({ ...options, update: { ...(options.update ?? {}), status: DISCORD_EVENT_STATUS.completed } }).then((receipt) => Object.freeze({ ...receipt, status: "closed-out", closeout: "event-status-completed; organizer follow-up remains human-owned" }));
}

function discordEventPayload(event) { return { name: event.title, ...(event.description === undefined ? {} : { description: event.description }), scheduled_start_time: event.startAt, scheduled_end_time: event.endAt, privacy_level: 2, entity_type: 2, channel_id: event.channelId }; }
function updatePayload(input) { if (input === null || typeof input !== "object" || Array.isArray(input)) throw new TypeError("event update must be an object"); const body = {}; if (input.title !== undefined) body.name = boundedText(input.title, "title", 100); if (input.description !== undefined) body.description = boundedText(input.description, "description", 1000); if (input.startAt !== undefined) body.scheduled_start_time = isoInstant(input.startAt, "startAt"); if (input.endAt !== undefined) body.scheduled_end_time = isoInstant(input.endAt, "endAt"); if (input.status !== undefined) { if (!Object.values(DISCORD_EVENT_STATUS).includes(input.status)) throw new TypeError("event update status is invalid"); body.status = input.status; } if (Object.keys(body).length === 0) throw new TypeError("event update must change at least one field"); return body; }
function normalizeDiscordEvent(value, guildId) { if (value === null || typeof value !== "object" || Array.isArray(value)) throw new TypeError("Discord scheduled event must be an object"); assertIdentifier(value.id, "Discord event id"); if (value.guild_id !== undefined && value.guild_id !== guildId) throw new TypeError("Discord scheduled event guild differs from requested guild"); const startAt = isoInstant(value.scheduled_start_time, "Discord scheduled_start_time"), endAt = value.scheduled_end_time === null || value.scheduled_end_time === undefined ? null : isoInstant(value.scheduled_end_time, "Discord scheduled_end_time"); return Object.freeze({ id: value.id, guildId, name: boundedText(value.name, "Discord event name", 100), status: statusName(value.status), startAt, endAt, channelId: value.channel_id ?? null, rsvpCount: value.user_count ?? 0 }); }
function statusName(value) { return Object.entries(DISCORD_EVENT_STATUS).find(([, code]) => code === value)?.[0] ?? "unknown"; }
function isoInstant(value, name) { if (typeof value !== "string" || !/([zZ]|[+-]\d\d:\d\d)$/u.test(value)) throw new TypeError(`${name} must be an ISO instant with timezone`); const ms = Date.parse(value); if (!Number.isFinite(ms)) throw new TypeError(`${name} must be a valid ISO instant`); return new Date(ms).toISOString(); }
function boundedText(value, name, maximum) { if (typeof value !== "string" || value.trim() === "" || value.length > maximum) throw new TypeError(`${name} must be a nonempty string no longer than ${maximum}`); return value; }
function assertIdentifier(value, name) { if (typeof value !== "string" || value.trim() === "") throw new TypeError(`${name} is required`); }
function requireDiscord(discord) { if (discord === null || typeof discord !== "object" || typeof discord.request !== "function") throw new TypeError("Discord REST boundary with request() is required"); }
