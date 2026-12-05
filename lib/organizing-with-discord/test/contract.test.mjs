import assert from "node:assert/strict";
import test from "node:test";
import { createHmac } from "node:crypto";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { dataMountRoot, readLog } from "@emsenn/organizing-with-agents/mount";
import * as discord from "../dist/index.mjs";

test("public surface is organizer-named and exposes reducible Discord algebra actions", () => {
  assert.equal(typeof discord.runDiscordOrganizer, "function");
  assert.equal(`runDiscord${"Agent"}` in discord, false);
  assert.equal(typeof discord.discordOrganizer, "function");
  assert.equal(`discord${"Agent"}` in discord, false);

  const spec = discord.discordMessageSpec({
    embeds: [{ title: "Status", fields: [{ name: "phase", value: "admitted" }] }],
    selects: [{ customId: "route", options: [{ label: "Start", value: "start" }] }],
  });
  assert.deepEqual(discord.canonicalizeDiscordMessageSpecAction.run(spec), spec);

  const grant = discord.discordCapabilityGrant({ capabilities: ["read", "measure"] });
  assert.deepEqual(discord.canonicalizeDiscordCapabilityGrantAction.run(grant), grant);

  const organizer = discord.discordOrganizer({ id: "discord-organizer:guild-0", guildId: "guild-0" });
  assert.equal(discord.canonicalizeDiscordOrganizerAction.run(organizer).kind, "discord.organizer.carrier");
});

test("capability grants are the tool permission surface", () => {
  assert.deepEqual(
    discord.toolsFor(["measure"]).map((tool) => tool.name),
    ["measure_server", "rescue_knowledge", "done"],
  );

  assert.deepEqual(
    discord.toolsFor(["read"]).map((tool) => tool.name),
    [
      "list_channels",
      "read_messages",
      "list_roles",
      "list_personas",
      "list_commands",
      "recommend_to_moderators",
      "done",
    ],
  );

  assert.deepEqual(
    discord.toolsFor(["manage-memberships"]).map((tool) => tool.name),
    ["list_membership_plans", "create_membership_checkout", "done"],
  );

  assert.throws(() => discord.toolsFor(["admin"]), /discord capability grant/);
});

test("dispatch admits rich message specs and refuses invalid dispatch intents", async () => {
  const guild = discord.inMemoryGuild({ channels: [{ id: "general", name: "general" }] });
  const executor = discord.discordExecutor(guild.transport, "discord-organizer:guild-0", "guild-0");

  const invalid = await executor.execute({ name: "", arguments: {} });
  assert.equal(invalid.toolRun.status, "refused");
  assert.equal(invalid.toolRun.gate, "arguments");

  const sent = await executor.execute({
    name: "send_message",
    arguments: {
      channel_id: "general",
      selects: [{ custom_id: "route", options: [{ label: "Start", value: "start" }] }],
    },
  });
  assert.equal(sent.toolRun.status, "ok");
  assert.deepEqual(guild.posts, [{ channelId: "general", content: "[1 select(s)]", as: "agent" }]);
});

test("in-memory transport fails unknown channels instead of inventing them", async () => {
  const guild = discord.inMemoryGuild({ channels: [{ id: "general", name: "general" }] });
  const executor = discord.discordExecutor(guild.transport, "discord-organizer:guild-0", "guild-0");

  const result = await executor.execute({
    name: "send_message",
    arguments: { channel_id: "missing", content: "hello" },
  });

  assert.equal(result.toolRun.status, "unsettled");
  assert.equal(result.toolRun.gate, "transport");
  assert.match(result.toolRun.reason, /no channel missing/);
});

test("channel permission overwrites survive create and modify", async () => {
  const guild = discord.inMemoryGuild({ guild: { id: "guild-0", name: "guild" } });

  const created = await guild.transport.createChannel("guild-0", {
    name: "admin-channel",
    permissionOverwrites: [
      { id: "guild-0", type: "role", allow: "0", deny: "1024" },
      { id: "admin-user", type: "member", allow: "68608", deny: "0" },
    ],
  });
  assert.deepEqual(created.permissionOverwrites, [
    { id: "guild-0", type: "role", allow: "0", deny: "1024" },
    { id: "admin-user", type: "member", allow: "68608", deny: "0" },
  ]);

  const updated = await guild.transport.modifyChannel(created.id, {
    permissionOverwrites: [
      { id: "guild-0", type: "role", allow: "0", deny: "1024" },
      { id: "role-member", type: "role", allow: "68608", deny: "0" },
    ],
  });
  assert.deepEqual(updated.permissionOverwrites, [
    { id: "guild-0", type: "role", allow: "0", deny: "1024" },
    { id: "role-member", type: "role", allow: "68608", deny: "0" },
  ]);
});

test("human-only moderation remains a recommendation under the default gate", async () => {
  const guild = discord.inMemoryGuild({ channels: [{ id: "general", name: "general" }] });
  const executor = discord.discordExecutor(guild.transport, "discord-organizer:guild-0", "guild-0");

  const result = await executor.execute({
    name: "kick_member",
    arguments: { user_id: "user-1" },
  });

  assert.equal(result.toolRun.status, "refused");
  assert.equal(result.toolRun.gate, "human-only");
  assert.equal(guild.moderations.length, 0);
});

test("human recommendations ping the configured admin channel", async () => {
  const guild = discord.inMemoryGuild({
    channels: [{ id: "admin-channel", name: "admin-channel" }],
  });
  const executor = discord.discordExecutor(guild.transport, "discord-organizer:guild-0", "guild-0", {
    adminChannelId: "admin-channel",
    adminUserId: "admin-user",
  });

  const result = await executor.execute({
    name: "recommend_to_moderators",
    arguments: { matter: "member distress", reason: "needs human care" },
  });

  assert.equal(result.toolRun.status, "ok");
  assert.equal(result.toolRun.output.adminNotice.mentionedUserId, "admin-user");
  assert.deepEqual(guild.posts, [{
    channelId: "admin-channel",
    content: "<@admin-user> Human escalation: member distress\nReason: needs human care",
    as: "agent",
  }]);
});

test("permissive human-only actions notify admin while executing", async () => {
  const guild = discord.inMemoryGuild({
    channels: [{ id: "admin-channel", name: "admin-channel" }],
  });
  const executor = discord.discordExecutor(guild.transport, "discord-organizer:guild-0", "guild-0", {
    gate: "off",
    adminChannelId: "admin-channel",
    adminUserId: "admin-user",
  });

  const result = await executor.execute({
    name: "kick_member",
    arguments: { user_id: "user-1" },
  });

  assert.equal(result.toolRun.status, "ok");
  assert.deepEqual(guild.moderations, [{ action: "kick", userId: "user-1" }]);
  assert.equal(guild.posts.length, 1);
  assert.equal(guild.posts[0].channelId, "admin-channel");
  assert.match(guild.posts[0].content, /^<@admin-user> Admin notice: steward is executing kick_member/);
});

test("membership webhooks settle to entitlements and Discord role changes", () => {
  const program = discord.membershipProgram({
    id: "memberships",
    guildId: "guild-0",
    currency: "usd",
    successUrl: "https://example.test/success",
    cancelUrl: "https://example.test/cancel",
    providers: ["stripe-checkout", "mock"],
    fulfillment: ["active entitlement grants a Discord role"],
    plans: [{
      id: "member-monthly",
      name: "Member",
      roleId: "role-member",
      access: "member",
      interval: "month",
      priceUsd: "9.00",
      vaultMounts: ["content/member"],
      lanes: ["briefings"],
      benefits: ["briefings"],
      providerPrices: [{ provider: "stripe-checkout", externalPriceId: "price_123" }],
    }],
  });

  assert.deepEqual(discord.canonicalizeMembershipProgramAction.run(program), program);
  const digest = discord.summarizeMembershipProgram(program);
  assert.equal(digest.stripeEnabled, true);
  assert.equal(digest.cryptoEnabled, false);

  const payload = JSON.stringify({
    id: "evt_1",
    type: "checkout.session.completed",
    data: {
      object: {
        id: "cs_1",
        customer: "cus_1",
        subscription: "sub_1",
        payment_status: "paid",
        metadata: {
          membershipPlanId: "member-monthly",
          discordGuildId: "guild-0",
          discordUserId: "user-1",
          discordRoleId: "role-member",
        },
      },
    },
  });
  const entitlement = discord.stripeWebhookToMembershipEntitlement(program, payload);
  assert.equal(entitlement.status, "active");
  assert.equal(entitlement.roleId, "role-member");

  const [grant] = discord.roleChangesForEntitlements(program, [entitlement]);
  assert.equal(grant.kind, "assign-role");
  assert.equal(grant.userId, "user-1");
  assert.equal(grant.roleId, "role-member");

  const secret = "whsec_test";
  const timestamp = "1700000000";
  const signature = createHmac("sha256", secret).update(`${timestamp}.${payload}`).digest("hex");
  assert.equal(discord.verifyStripeMembershipWebhook(payload, `t=${timestamp},v1=${signature}`, secret), true);
  assert.equal(discord.verifyStripeMembershipWebhook(payload, `t=${timestamp},v1=bad`, secret), false);
});

test("membership tools list plans and create checkout instructions through the executor", async () => {
  const program = discord.membershipProgram({
    id: "memberships",
    guildId: "guild-0",
    currency: "usd",
    successUrl: "https://example.test/success",
    cancelUrl: "https://example.test/cancel",
    providers: ["stripe-checkout", "hive-transfer", "mock"],
    fulfillment: ["active entitlement grants a Discord role"],
    plans: [{
      id: "member-monthly",
      name: "Member",
      roleId: "role-member",
      access: "member",
      interval: "month",
      priceUsd: "9.00",
      vaultMounts: ["content/member"],
      lanes: ["briefings"],
      benefits: ["briefings"],
      providerPrices: [
        { provider: "stripe-checkout", externalPriceId: "price_123" },
        { provider: "hive-transfer", cryptoAsset: "HIVE" },
      ],
    }],
  });
  const guild = discord.inMemoryGuild({ channels: [{ id: "general", name: "general" }] });
  const executor = discord.discordExecutor(guild.transport, "discord-organizer:guild-0", "guild-0", {
    membership: discord.localMembershipService(program),
  });

  const plans = await executor.execute({ name: "list_membership_plans", arguments: {} });
  assert.equal(plans.toolRun.status, "ok");
  assert.equal(plans.toolRun.output[0].id, "member-monthly");

  const checkout = await executor.execute({
    name: "create_membership_checkout",
    arguments: { user_id: "user-1", plan_id: "member-monthly", provider: "hive-transfer" },
  });
  assert.equal(checkout.toolRun.status, "ok");
  assert.equal(checkout.toolRun.output.instructions.kind, "hive-transfer");
  assert.match(checkout.toolRun.output.instructions.memo, /user-1/);
});

test("membership env resolution and fulfillment are explicit at the Discord boundary", async () => {
  const program = discord.membershipProgram({
    id: "memberships",
    guildId: "guild-0",
    currency: "usd",
    successUrl: "env:MEMBERSHIP_SUCCESS_URL",
    cancelUrl: "env:MEMBERSHIP_CANCEL_URL",
    providers: ["stripe-checkout"],
    fulfillment: ["active entitlement grants a Discord role"],
    plans: [{
      id: "member-monthly",
      name: "Member",
      roleId: "env:MEMBER_ROLE_ID",
      access: "member",
      interval: "month",
      priceUsd: "9.00",
      vaultMounts: ["content/member"],
      lanes: ["briefings"],
      benefits: ["briefings"],
      providerPrices: [{ provider: "stripe-checkout", externalPriceId: "env:STRIPE_PRICE_ID" }],
    }],
  });

  assert.deepEqual(
    [...discord.unresolvedMembershipEnvReferences(program)].sort(),
    ["MEMBER_ROLE_ID", "MEMBERSHIP_CANCEL_URL", "MEMBERSHIP_SUCCESS_URL", "STRIPE_PRICE_ID"].sort(),
  );
  const resolved = discord.resolveMembershipProgramEnv(program, {
    MEMBERSHIP_SUCCESS_URL: "https://example.test/success",
    MEMBERSHIP_CANCEL_URL: "https://example.test/cancel",
    MEMBER_ROLE_ID: "role-member",
    STRIPE_PRICE_ID: "price_123",
  });
  assert.equal(resolved.plans[0].roleId, "role-member");
  assert.equal(resolved.plans[0].providerPrices[0].externalPriceId, "price_123");

  const entitlement = discord.membershipEntitlement({
    id: "ent-1",
    provider: "stripe-checkout",
    guildId: "guild-0",
    userId: "user-1",
    planId: "member-monthly",
    roleId: "role-member",
    status: "active",
  });
  const [change] = discord.roleChangesForEntitlements(resolved, [entitlement]);
  const [dry] = await discord.applyMembershipRoleChanges(null, [change]);
  assert.equal(dry.applied, false);
  assert.match(dry.detail, /dry run/);

  const guild = discord.inMemoryGuild({ roles: [{ id: "role-member", name: "Member" }] });
  const [live] = await discord.applyMembershipRoleChanges(guild.transport, [change]);
  assert.equal(live.applied, true);
  assert.equal(live.detail, "role assigned");
});

test("membership entitlements persist as latest state and reconcile Discord roles", async () => {
  const program = discord.membershipProgram({
    id: "memberships",
    guildId: "guild-0",
    currency: "usd",
    successUrl: "https://example.test/success",
    cancelUrl: "https://example.test/cancel",
    providers: ["stripe-checkout"],
    fulfillment: ["active entitlement grants a Discord role"],
    plans: [{
      id: "member-monthly",
      name: "Member",
      roleId: "role-member",
      access: "member",
      interval: "month",
      priceUsd: "9.00",
      vaultMounts: ["content/member"],
      lanes: ["briefings"],
      benefits: ["briefings"],
      providerPrices: [{ provider: "stripe-checkout", externalPriceId: "price_123" }],
    }],
  });
  const root = await mkdtemp(path.join(tmpdir(), "discord-membership-ledger-"));
  const file = path.join(root, "membership", "entitlements.json");

  const activePayload = JSON.stringify({
    id: "evt_active",
    type: "checkout.session.completed",
    data: {
      object: {
        id: "cs_1",
        customer: "cus_1",
        subscription: "sub_1",
        payment_status: "paid",
        metadata: {
          membershipPlanId: "member-monthly",
          discordGuildId: "guild-0",
          discordUserId: "user-1",
        },
      },
    },
  });
  const active = discord.stripeWebhookToMembershipEntitlement(program, activePayload);
  assert.equal(active.providerSubscriptionId, "sub_1");
  assert.equal(active.status, "active");
  const storedActive = await discord.recordMembershipEntitlement(file, active);
  assert.equal(storedActive.length, 1);

  const cancelledPayload = JSON.stringify({
    id: "evt_cancelled",
    type: "customer.subscription.deleted",
    data: {
      object: {
        id: "sub_1",
        customer: "cus_1",
        status: "canceled",
        metadata: {
          membershipPlanId: "member-monthly",
          discordGuildId: "guild-0",
          discordUserId: "user-1",
        },
      },
    },
  });
  const cancelled = discord.stripeWebhookToMembershipEntitlement(program, cancelledPayload);
  assert.equal(cancelled.providerSubscriptionId, "sub_1");
  assert.equal(cancelled.status, "cancelled");
  const storedCancelled = await discord.recordMembershipEntitlement(file, cancelled);
  assert.equal(storedCancelled.length, 1);
  assert.equal(storedCancelled[0].status, "cancelled");

  const readBack = await discord.readMembershipEntitlements(file);
  assert.equal(readBack.length, 1);
  assert.equal(readBack[0].status, "cancelled");

  const guild = discord.inMemoryGuild({ roles: [{ id: "role-member", name: "Member" }] });
  await guild.transport.assignRole("guild-0", "user-1", "role-member");
  assert.deepEqual(guild.memberRolesNow().get("user-1"), ["role-member"]);

  const result = await discord.reconcileMembershipEntitlements(guild.transport, program, readBack);
  assert.equal(result.changes.length, 1);
  assert.equal(result.changes[0].kind, "remove-role");
  assert.equal(result.fulfillment[0].applied, true);
  assert.deepEqual(guild.memberRolesNow().get("user-1"), []);
});

test("tending posts a plain assistant answer back to the source channel", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "discord-tending-"));
  const guild = discord.inMemoryGuild({
    guild: { id: "guild-0", name: "Turntide Islands" },
    channels: [{ id: "general", name: "general" }],
  });
  const infer = async () => ({
    endpoint: "injected",
    model: "test",
    text: "The short answer is: meet the heat with mutual aid and receipts.",
    raw: {},
    promptBytes: 0,
  });

  const result = await discord.tendOnMessage({
    guildId: "guild-0",
    charter: "Answer climate-breakdown questions in public when useful.",
    transport: guild.transport,
    infer,
    root,
    recall: false,
    capabilities: ["read", "message"],
    maxSteps: 1,
  }, {
    type: "message",
    guildId: "guild-0",
    channelId: "general",
    messageId: "msg-user",
    authorId: "user-1",
    authorName: "member",
    authorBot: false,
    content: "What should we do about this heat wave?",
  });

  assert.notEqual(result, null);
  assert.equal(result.autoReply.channelId, "general");
  assert.equal(result.cost.events, 1);
  assert.equal(result.cost.inputTokens, 0);
  assert.ok(result.cost.outputTokens > 0);
  assert.equal(result.cost.totalTokens, result.cost.inputTokens + result.cost.outputTokens);
  assert.deepEqual(guild.posts, [{
    channelId: "general",
    content: "The short answer is: meet the heat with mutual aid and receipts.",
    as: "agent",
  }]);

  const log = await readLog(dataMountRoot({ root }), "discord-organizer");
  const ingested = log.find((entry) => entry?.kind === "discord-message" && entry.message === "msg-user");
  assert.equal(ingested.guild, "guild-0");
  assert.equal(ingested.channel, "general");
  assert.equal(ingested.author, "user-1");
  assert.equal(ingested.content, "What should we do about this heat wave?");
  assert.equal(ingested.contentPresent, true);
});

test("tending ingests bot messages even when bot pulses are ignored", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "discord-ingress-"));
  const guild = discord.inMemoryGuild({
    guild: { id: "guild-0", name: "Turntide Islands" },
    channels: [{ id: "ai-archipelago", name: "ai-archipelago" }],
  });

  const result = await discord.tendOnMessage({
    guildId: "guild-0",
    charter: "Remember accessible Discord messages without looping on bots.",
    transport: guild.transport,
    infer: async () => {
      throw new Error("ignored bot messages must not invoke inference");
    },
    root,
    recall: false,
    capabilities: ["read", "message"],
  }, {
    type: "message",
    guildId: "guild-0",
    channelId: "ai-archipelago",
    messageId: "bot-message",
    authorId: "bot-1",
    authorName: "neighbor-bot",
    authorBot: true,
    content: "Archipelago bot transcript line.",
  });

  assert.equal(result, null);
  const log = await readLog(dataMountRoot({ root }), "discord-organizer");
  const ingested = log.find((entry) => entry?.kind === "discord-message" && entry.message === "bot-message");
  assert.equal(ingested.guild, "guild-0");
  assert.equal(ingested.channel, "ai-archipelago");
  assert.equal(ingested.authorBot, true);
  assert.equal(ingested.content, "Archipelago bot transcript line.");
});

test("tendGuild turns gateway message dispatches into agent replies", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "discord-gateway-tending-"));
  const guild = discord.inMemoryGuild({
    guild: { id: "guild-0", name: "Turntide Islands" },
    channels: [{ id: "general", name: "general" }],
  });
  const infer = async () => ({
    endpoint: "injected",
    model: "test",
    text: "Gateway path heard: keep public replies grounded and useful.",
    raw: {},
    promptBytes: 0,
  });

  let readyId = null;
  let closed = false;
  const pulse = new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error("gateway pulse timed out")), 1000);
    const tending = discord.tendGuild({
      guildId: "guild-0",
      charter: "Answer climate-breakdown questions in public when useful.",
      transport: guild.transport,
      infer,
      root,
      recall: false,
      capabilities: ["read", "message"],
      maxSteps: 1,
      gateway: (options) => {
        queueMicrotask(() => {
          options.onReady?.("bot-self");
          options.onEvent({
            type: "message",
            guildId: "guild-0",
            channelId: "general",
            messageId: "msg-gateway",
            authorId: "user-1",
            authorName: "member",
            authorBot: false,
            content: "Did the gateway path reach the steward?",
          });
        });
        return { close: () => { closed = true; } };
      },
    }, {
      onReady: (id) => { readyId = id; },
      onPulse: (result) => {
        clearTimeout(timeout);
        tending.close();
        resolve(result);
      },
      onError: (error) => {
        clearTimeout(timeout);
        tending.close();
        reject(error);
      },
    });
  });

  const result = await pulse;
  assert.equal(readyId, "bot-self");
  assert.equal(closed, true);
  assert.equal(result.event.type, "message");
  assert.equal(result.autoReply.channelId, "general");
  assert.equal(result.cost.events, 1);
  assert.deepEqual(guild.posts, [{
    channelId: "general",
    content: "Gateway path heard: keep public replies grounded and useful.",
    as: "agent",
  }]);
});
