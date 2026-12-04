import assert from "node:assert/strict";
import test from "node:test";
import { cancelScheduledEvent, closeoutScheduledEvent, createEventLifecycleState, createScheduledEvent, eventConfiguration, listUpcomingScheduledEvents, observeRsvpCount, planEventReminders, updateScheduledEvent } from "../src/discord-scheduled-events.mjs";

const event = Object.freeze({ id: "field-notes-1", guildId: "guild", channelId: "voice", title: "Field notes", organizerId: "organizer", startAt: "2026-09-01T18:00:00-05:00", endAt: "2026-09-01T19:00:00-05:00", description: "A bounded community check-in." });
function discord() { const calls = []; return { calls, async request(call) { calls.push(call); const id = call.path.match(/scheduled-events\/([^?]+)/u)?.[1] ?? "discord-1"; return call.method === "GET" && call.path.includes("scheduled-events?") ? [{ id: "past", guild_id: "guild", name: "Past", status: 1, scheduled_start_time: "2026-08-01T00:00:00Z", user_count: 2 }, { id: "next", guild_id: "guild", name: "Next", status: 1, scheduled_start_time: "2026-09-02T00:00:00Z", user_count: 3 }] : { id, guild_id: "guild", name: call.body?.name ?? "Field notes", status: call.body?.status ?? 1, scheduled_start_time: call.body?.scheduled_start_time ?? "2026-09-01T23:00:00Z", scheduled_end_time: call.body?.scheduled_end_time ?? "2026-09-02T00:00:00Z", channel_id: "voice", user_count: 4 }; } }; }

test("event configuration normalizes timezone-safe instants and refuses invalid intervals", () => {
  assert.equal(eventConfiguration(event).startAt, "2026-09-01T23:00:00.000Z");
  assert.throws(() => eventConfiguration({ ...event, endAt: event.startAt }), /after/u);
  assert.throws(() => eventConfiguration({ ...event, startAt: "2026-09-01" }), /timezone/u);
});

test("creation is idempotent and uses only the injected REST boundary", async () => {
  const boundary = discord(), state = createEventLifecycleState();
  const first = await createScheduledEvent({ discord: boundary, state, event, idempotencyKey: "field-notes-1:create", recordedAt: "2026-08-30T00:00:00Z" });
  const second = await createScheduledEvent({ discord: boundary, state, event, idempotencyKey: "field-notes-1:create", recordedAt: "2026-08-30T00:01:00Z" });
  assert.equal(first.status, "created"); assert.equal(second.idempotent, true); assert.equal(boundary.calls.length, 1); assert.equal(boundary.calls[0].path, "/guilds/guild/scheduled-events");
});

test("list, update, cancel, RSVP observation, reminder plan, and closeout retain bounded lifecycle facts", async () => {
  const boundary = discord(), state = createEventLifecycleState();
  const upcoming = await listUpcomingScheduledEvents({ discord: boundary, guildId: "guild", now: "2026-09-01T00:00:00Z" });
  assert.deepEqual(upcoming.map((row) => row.id), ["next"]);
  const updated = await updateScheduledEvent({ discord: boundary, state, guildId: "guild", discordEventId: "discord-1", update: { title: "Rescheduled notes", startAt: "2026-09-02T00:00:00Z" } });
  assert.equal(updated.status, "updated");
  assert.equal((await cancelScheduledEvent({ discord: boundary, state, guildId: "guild", discordEventId: "discord-1" })).status, "cancelled");
  assert.equal((await observeRsvpCount({ discord: boundary, guildId: "guild", discordEventId: "discord-1" })).rsvpCount, 4);
  const plan = planEventReminders({ event, now: "2026-08-30T00:00:00Z", offsetsMs: [86400000, 3600000] }); assert.equal(plan.automaticDelivery, false); assert.equal(plan.reminders.length, 2);
  assert.equal((await closeoutScheduledEvent({ discord: boundary, state, guildId: "guild", discordEventId: "discord-1" })).status, "closed-out");
  assert.ok(boundary.calls.some((call) => call.method === "PATCH" && call.body.status === 4)); assert.ok(boundary.calls.some((call) => call.method === "PATCH" && call.body.status === 3));
});
