/**
 * dispatch — execute one agent tool call against a DiscordTransport.
 *
 * The bridge between the agent's vocabulary (./operations) and the boundary
 * (./transport). Each call settles into a ToolRun — the canonical
 * @emsenn/organizing-with-llm-agents/running outcome carrier (ok / refused /
 * unsettled, with its bilattice charge) — so a Discord agent's loop settles by
 * the exact law every other agent loop uses. Each successful mutation also emits
 * the topology facts (./topology) that mount the new channel / role / persona
 * into the same meme floor as the agent that created it.
 *
 * An executor is stateful in exactly one respect: it remembers the personas it
 * minted (with their webhook tokens, which never leave this process) so the agent
 * can post as a bot it created by id alone.
 */
import type { JsonValue, ToolCall } from "@emsenn/organizing-with-agents/algebra";
import { toolRunCharge, type ToolRun, type ToolRunStatus } from "@emsenn/organizing-with-llm-agents/running";
import type { UtteranceCarrier } from "@emsenn/relating";
import { dataMountRoot } from "@emsenn/organizing-with-agents/mount";
import type { DiscordTransport, Persona } from "./transport.mjs";
import type { ButtonSpec, EmbedSpec, MessageSpec, SelectSpec } from "./messages.mjs";
import { OPERATION_BY_NAME, DONE_TOOL } from "./operations.mjs";
import { channelTerm, created, guildTerm, personaTerm, postsAs, roleTerm, tends, within } from "./topology.mjs";
import { isHumanOnly, recommendationFor, type GateMode } from "./policy.mjs";
import { witnessServer, recordMeasurement } from "./witnessing.mjs";
import { countDurableExports, exportKnowledge } from "./enclosure.mjs";
import { type ServerMeasurement } from "./capital.mjs";
import { discordDispatchIntent, discordMessageSpec } from "./algebra/index.mjs";
import type { MembershipProviderKind, MembershipService } from "./membership.mjs";

/** The settled outcome of dispatching one tool call. */
export type DispatchOutcome = Readonly<{
  toolRun: ToolRun;
  /** Topology utterances the mutation produced (created/within/tends/posts-as). */
  facts: readonly UtteranceCarrier[];
  /** True when the call was the `done` yield. */
  done: boolean;
  /** The agent's one-line summary, when done. */
  doneSummary?: string;
}>;

/** A stateful executor bound to one agent operating one guild. */
export interface DiscordExecutor {
  execute(call: ToolCall): Promise<DispatchOutcome>;
  /** The personas minted so far, by id. */
  personas(): readonly Persona[];
}

function args(call: ToolCall): Record<string, JsonValue> {
  const a = call.arguments;
  return a !== null && typeof a === "object" && !Array.isArray(a) ? (a as Record<string, JsonValue>) : {};
}
function reqStr(a: Record<string, JsonValue>, key: string): string {
  const v = a[key];
  if (typeof v !== "string" || v.length === 0) throw new ArgError(`missing or empty "${key}"`);
  return v;
}
function optStr(a: Record<string, JsonValue>, key: string): string | undefined {
  const v = a[key];
  return typeof v === "string" && v.length > 0 ? v : undefined;
}
function optNum(a: Record<string, JsonValue>, key: string): number | undefined {
  const v = a[key];
  return typeof v === "number" ? v : undefined;
}
function optBool(a: Record<string, JsonValue>, key: string): boolean | undefined {
  const v = a[key];
  return typeof v === "boolean" ? v : undefined;
}
function optObj(a: Record<string, JsonValue>, key: string): Record<string, JsonValue> | undefined {
  const v = a[key];
  return v !== null && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, JsonValue>) : undefined;
}
function optArr(a: Record<string, JsonValue>, key: string): readonly JsonValue[] | undefined {
  const v = a[key];
  return Array.isArray(v) ? v : undefined;
}
function reqStrArray(a: Record<string, JsonValue>, key: string): readonly string[] {
  const v = a[key];
  if (!Array.isArray(v)) throw new ArgError(`missing or non-array "${key}"`);
  return v.filter((x): x is string => typeof x === "string");
}

/** Build a MessageSpec from send_message-style args: content plus optional embed and buttons. */
function messageSpecFrom(a: Record<string, JsonValue>): MessageSpec {
  const spec: { content?: string; embeds?: EmbedSpec[]; buttons?: ButtonSpec[]; selects?: SelectSpec[] } = {};
  const content = optStr(a, "content");
  if (content !== undefined) spec.content = content;
  const embed = optObj(a, "embed");
  if (embed !== undefined) {
    const fieldsRaw = Array.isArray(embed["fields"]) ? embed["fields"] : [];
    const fields = fieldsRaw
      .map((f) => (f !== null && typeof f === "object" && !Array.isArray(f) ? (f as Record<string, JsonValue>) : {}))
      .filter((f) => typeof f["name"] === "string" && typeof f["value"] === "string")
      .map((f) => ({ name: f["name"] as string, value: f["value"] as string }));
    spec.embeds = [{
      ...(typeof embed["title"] === "string" ? { title: embed["title"] } : {}),
      ...(typeof embed["description"] === "string" ? { description: embed["description"] } : {}),
      ...(typeof embed["color"] === "number" ? { color: embed["color"] } : {}),
      ...(typeof embed["footer"] === "string" ? { footer: embed["footer"] } : {}),
      ...(fields.length === 0 ? {} : { fields }),
    }];
  }
  const buttons = optArr(a, "buttons");
  if (buttons !== undefined) {
    const built = buttons
      .map((b) => (b !== null && typeof b === "object" && !Array.isArray(b) ? (b as Record<string, JsonValue>) : {}))
      .filter((b) => typeof b["label"] === "string")
      .map((b) => ({
        label: b["label"] as string,
        customId: typeof b["custom_id"] === "string" ? b["custom_id"] : (b["label"] as string),
        ...(typeof b["style"] === "number" ? { style: b["style"] } : {}),
      }));
    if (built.length > 0) spec.buttons = built;
  }
  const selects = optArr(a, "selects");
  if (selects !== undefined) {
    const built = selects
      .map((s) => (s !== null && typeof s === "object" && !Array.isArray(s) ? (s as Record<string, JsonValue>) : {}))
      .filter((s) => typeof s["custom_id"] === "string" && Array.isArray(s["options"]))
      .map((s) => {
        const options = (s["options"] as readonly JsonValue[])
          .map((o) => (o !== null && typeof o === "object" && !Array.isArray(o) ? (o as Record<string, JsonValue>) : {}))
          .filter((o) => typeof o["label"] === "string" && typeof o["value"] === "string")
          .map((o) => ({
            label: o["label"] as string,
            value: o["value"] as string,
            ...(typeof o["description"] === "string" ? { description: o["description"] } : {}),
          }));
        return {
          customId: s["custom_id"] as string,
          options,
          ...(typeof s["placeholder"] === "string" ? { placeholder: s["placeholder"] } : {}),
          ...(typeof s["min_values"] === "number" ? { minValues: s["min_values"] } : {}),
          ...(typeof s["max_values"] === "number" ? { maxValues: s["max_values"] } : {}),
        };
      })
      .filter((s) => s.options.length > 0);
    if (built.length > 0) spec.selects = built;
  }
  return discordMessageSpec(spec);
}

class ArgError extends Error {}

function admitDispatchIntent(agentId: string, guildId: string, call: ToolCall): ToolCall {
  try {
    const admitted = discordDispatchIntent({ agentId, guildId, call }).call as ToolCall;
    if (admitted.name.length === 0) throw new TypeError("tool name is required");
    return admitted;
  } catch (error) {
    throw new ArgError(`invalid dispatch intent: ${(error as Error).message}`);
  }
}

function settle(
  call: ToolCall,
  status: ToolRunStatus,
  gate: string,
  ran: boolean,
  output: JsonValue | undefined,
  reason: string | undefined,
): ToolRun {
  return {
    call,
    status,
    charge: toolRunCharge(status, { tool: call.name, gate }),
    ran,
    gate,
    ...(output === undefined ? {} : { output }),
    ...(reason === undefined ? {} : { reason }),
  };
}

/**
 * Build an executor that runs tool calls against `transport` for `agentId`
 * operating `guildId`. Unknown tools and bad arguments settle as `refused`;
 * transport faults settle as `unsettled` (no determinate result) — never thrown,
 * so one bad call never crashes the loop.
 */
/** Options for the executor: the data-mount root (for measurement/rescue) and the
 *  human-boundary gate mode (default `enforce`, per capital.md §12). */
export type ExecutorOptions = Readonly<{
  root?: string;
  gate?: GateMode;
  now?: () => string;
  membership?: MembershipService;
  adminChannelId?: string;
  adminUserId?: string;
}>;

export function discordExecutor(
  transport: DiscordTransport,
  agentId: string,
  guildId: string,
  options: ExecutorOptions = {},
): DiscordExecutor {
  const personaRegistry = new Map<string, Persona>();
  const root = dataMountRoot(options.root === undefined ? {} : { root: options.root });
  const gate: GateMode = options.gate ?? "enforce";
  const clock = options.now ?? (() => new Date().toISOString());
  let cachedAppId: string | null = null;
  const ensureAppId = async (): Promise<string> => {
    if (cachedAppId === null) cachedAppId = await transport.getApplicationId();
    return cachedAppId;
  };
  const adminNotice = async (content: string): Promise<JsonValue | null> => {
    if (options.adminChannelId === undefined) return null;
    const mention = options.adminUserId === undefined ? "" : `<@${options.adminUserId}> `;
    const message = await transport.createMessage(options.adminChannelId, {
      content: `${mention}${content}`,
      ...(options.adminUserId === undefined ? {} : { allowedMentions: { users: [options.adminUserId] } }),
    });
    return {
      posted: true,
      channelId: options.adminChannelId,
      messageId: message.id,
      ...(options.adminUserId === undefined ? {} : { mentionedUserId: options.adminUserId }),
    };
  };

  async function run(call: ToolCall): Promise<DispatchOutcome> {
    const operation = OPERATION_BY_NAME.get(call.name);
    if (operation === undefined) {
      return { toolRun: settle(call, "refused", "capability", false, undefined, `unknown tool "${call.name}"`), facts: [], done: false };
    }
    const a = args(call);
    const facts: UtteranceCarrier[] = [];

    // The automate/keep-human boundary (capital.md §12). Under `enforce`, a
    // human-reserved action is not executed — it becomes a recommendation.
    if (gate !== "off" && isHumanOnly(call.name)) {
      const recommendation = recommendationFor(call.name, a);
      if (gate === "enforce") {
        const notice = await adminNotice(
          `Human escalation: ${call.name} was not executed.\nReason: ${recommendation.reason}`,
        );
        return {
          toolRun: settle(call, "refused", "human-only", false, {
            ...(recommendation as unknown as Record<string, JsonValue>),
            ...(notice === null ? { posted: false } : { adminNotice: notice }),
          }, recommendation.reason),
          facts: [],
          done: false,
        };
      }
      await adminNotice(
        `Admin notice: steward is executing ${call.name}.\nReason: ${recommendation.reason}`,
      );
    } else if (gate === "off" && isHumanOnly(call.name)) {
      const recommendation = recommendationFor(call.name, a);
      await adminNotice(
        `Admin notice: steward is executing ${call.name} with policy gate off.\nReason: ${recommendation.reason}`,
      );
    }

    if (call.name === DONE_TOOL) {
      const summary = optStr(a, "summary") ?? "(no summary)";
      return { toolRun: settle(call, "ok", "tool-call", true, { summary }, undefined), facts: [], done: true, doneSummary: summary };
    }

    let output: JsonValue;
    switch (call.name) {
      case "list_channels": {
        const channels = await transport.listChannels(guildId);
        output = channels.map((c) => ({ id: c.id, name: c.name, type: c.type }));
        break;
      }
      case "read_messages": {
        const channelId = reqStr(a, "channel_id");
        const messages = await transport.listMessages(channelId, optNum(a, "limit") ?? 50);
        output = messages.map((m) => ({ id: m.id, author: m.authorName, bot: m.authorBot, content: m.content }));
        break;
      }
      case "list_roles": {
        const roles = await transport.listRoles(guildId);
        output = roles.map((r) => ({ id: r.id, name: r.name }));
        break;
      }
      case "list_personas": {
        const channelId = reqStr(a, "channel_id");
        const personas = await transport.listPersonas(channelId);
        for (const p of personas) if (p.token !== null) personaRegistry.set(p.id, p);
        output = personas.map((p) => ({ id: p.id, name: p.name }));
        break;
      }
      case "send_message": {
        const channelId = reqStr(a, "channel_id");
        const spec = messageSpecFrom(a);
        if (spec.content === undefined && spec.embeds === undefined && spec.buttons === undefined && spec.selects === undefined) {
          throw new ArgError(`"content", "embed", "buttons", or "selects" required`);
        }
        const message = await transport.createMessage(channelId, spec);
        facts.push(tends(agentId, channelId));
        output = { id: message.id };
        break;
      }
      case "send_dm": {
        const dmChannelId = await transport.createDM(reqStr(a, "user_id"));
        const message = await transport.createMessage(dmChannelId, reqStr(a, "content"));
        output = { id: message.id, channel: dmChannelId };
        break;
      }
      case "respond_interaction": {
        await transport.respondToInteraction(reqStr(a, "interaction_id"), reqStr(a, "interaction_token"), {
          message: { content: reqStr(a, "content"), ...(optBool(a, "ephemeral") === true ? { ephemeral: true } : {}) },
        });
        output = { ok: true };
        break;
      }
      case "add_reaction": {
        await transport.addReaction(reqStr(a, "channel_id"), reqStr(a, "message_id"), reqStr(a, "emoji"));
        output = { ok: true };
        break;
      }
      case "edit_message": {
        const message = await transport.editMessage(reqStr(a, "channel_id"), reqStr(a, "message_id"), reqStr(a, "content"));
        output = { id: message.id };
        break;
      }
      case "delete_message": {
        await transport.deleteMessage(reqStr(a, "channel_id"), reqStr(a, "message_id"));
        output = { ok: true };
        break;
      }
      case "bulk_delete": {
        const ids = reqStrArray(a, "message_ids");
        await transport.bulkDeleteMessages(reqStr(a, "channel_id"), ids);
        output = { ok: true, deleted: ids.length };
        break;
      }
      case "pin_message": {
        await transport.pinMessage(reqStr(a, "channel_id"), reqStr(a, "message_id"));
        output = { ok: true };
        break;
      }
      case "unpin_message": {
        await transport.unpinMessage(reqStr(a, "channel_id"), reqStr(a, "message_id"));
        output = { ok: true };
        break;
      }
      case "create_channel": {
        const channel = await transport.createChannel(guildId, {
          name: reqStr(a, "name"),
          ...(optNum(a, "type") === undefined ? {} : { type: optNum(a, "type")! }),
          ...(optStr(a, "topic") === undefined ? {} : { topic: optStr(a, "topic")! }),
          ...(optStr(a, "parent_id") === undefined ? {} : { parentId: optStr(a, "parent_id")! }),
        });
        facts.push(created(agentId, channelTerm(channel.id)), within(channelTerm(channel.id), guildTerm(guildId)));
        output = { id: channel.id, name: channel.name };
        break;
      }
      case "modify_channel": {
        const channel = await transport.modifyChannel(reqStr(a, "channel_id"), {
          ...(optStr(a, "name") === undefined ? {} : { name: optStr(a, "name")! }),
          ...(optStr(a, "topic") === undefined ? {} : { topic: optStr(a, "topic")! }),
        });
        output = { id: channel.id, name: channel.name };
        break;
      }
      case "delete_channel": {
        await transport.deleteChannel(reqStr(a, "channel_id"));
        output = { ok: true };
        break;
      }
      case "create_thread": {
        const channelId = reqStr(a, "channel_id");
        const thread = await transport.createThread(channelId, { name: reqStr(a, "name") });
        facts.push(created(agentId, channelTerm(thread.id)), within(channelTerm(thread.id), channelTerm(channelId)));
        output = { id: thread.id, name: thread.name };
        break;
      }
      case "create_role": {
        const role = await transport.createRole(guildId, {
          name: reqStr(a, "name"),
          ...(optBool(a, "mentionable") === undefined ? {} : { mentionable: optBool(a, "mentionable")! }),
        });
        facts.push(created(agentId, roleTerm(role.id)), within(roleTerm(role.id), guildTerm(guildId)));
        output = { id: role.id, name: role.name };
        break;
      }
      case "delete_role": {
        await transport.deleteRole(guildId, reqStr(a, "role_id"));
        output = { ok: true };
        break;
      }
      case "assign_role": {
        await transport.assignRole(guildId, reqStr(a, "user_id"), reqStr(a, "role_id"));
        output = { ok: true };
        break;
      }
      case "remove_role": {
        await transport.removeRole(guildId, reqStr(a, "user_id"), reqStr(a, "role_id"));
        output = { ok: true };
        break;
      }
      case "create_persona": {
        const channelId = reqStr(a, "channel_id");
        const persona = await transport.createPersona(channelId, reqStr(a, "name"));
        personaRegistry.set(persona.id, persona);
        facts.push(
          created(agentId, personaTerm(persona.id)),
          within(personaTerm(persona.id), channelTerm(channelId)),
          postsAs(agentId, persona.id),
        );
        output = { id: persona.id, name: persona.name };
        break;
      }
      case "post_as_persona": {
        const personaId = reqStr(a, "persona_id");
        const persona = personaRegistry.get(personaId);
        if (persona === undefined) {
          return { toolRun: settle(call, "refused", "capability", false, undefined, `unknown persona "${personaId}"; create_persona first`), facts: [], done: false };
        }
        await transport.postAsPersona(persona, reqStr(a, "content"));
        facts.push(postsAs(agentId, personaId));
        output = { ok: true, as: persona.name };
        break;
      }
      case "delete_persona": {
        const personaId = reqStr(a, "persona_id");
        await transport.deletePersona(personaId);
        personaRegistry.delete(personaId);
        output = { ok: true };
        break;
      }
      case "kick_member": {
        await transport.kickMember(guildId, reqStr(a, "user_id"));
        output = { ok: true };
        break;
      }
      case "ban_member": {
        await transport.banMember(guildId, reqStr(a, "user_id"), optNum(a, "delete_message_seconds"));
        output = { ok: true };
        break;
      }
      case "timeout_member": {
        const minutes = optNum(a, "minutes") ?? 0;
        const until = minutes <= 0 ? null : new Date(Date.now() + minutes * 60_000).toISOString();
        await transport.timeoutMember(guildId, reqStr(a, "user_id"), until);
        output = { ok: true, until };
        break;
      }
      case "list_commands": {
        const appId = await ensureAppId();
        const commands = await transport.listCommands(appId, guildId);
        output = commands.map((c) => ({ id: c.id, name: c.name, description: c.description }));
        break;
      }
      case "register_command": {
        const appId = await ensureAppId();
        const command = await transport.registerCommand(appId, guildId, { name: reqStr(a, "name"), description: reqStr(a, "description") });
        output = { id: command.id, name: command.name };
        break;
      }
      case "delete_command": {
        const appId = await ensureAppId();
        await transport.deleteCommand(appId, guildId, reqStr(a, "command_id"));
        output = { ok: true };
        break;
      }
      case "list_membership_plans": {
        const service = options.membership;
        if (service === undefined) throw new ArgError("membership service not configured");
        output = service.listPlans().map((plan) => ({
          id: plan.id,
          name: plan.name,
          priceUsd: plan.priceUsd,
          interval: plan.interval,
          roleId: plan.roleId,
          lanes: plan.lanes,
          vaultMounts: plan.vaultMounts,
          benefits: plan.benefits,
        }));
        break;
      }
      case "create_membership_checkout": {
        const service = options.membership;
        if (service === undefined) throw new ArgError("membership service not configured");
        output = await service.createCheckout({
          userId: reqStr(a, "user_id"),
          planId: reqStr(a, "plan_id"),
          ...(optStr(a, "provider") === undefined ? {} : { provider: optStr(a, "provider") as MembershipProviderKind }),
        }) as unknown as JsonValue;
        break;
      }
      case "measure_server": {
        const now = clock();
        const exportedCount = await countDurableExports(root, guildId);
        const { measurement } = await witnessServer(transport, guildId, { exportedCount });
        await recordMeasurement(root, agentId, guildId, measurement, now).catch(() => 0);
        output = summarizeMeasurement(measurement);
        break;
      }
      case "rescue_knowledge": {
        const now = clock();
        const exportedCount = await countDurableExports(root, guildId);
        const { measurement } = await witnessServer(transport, guildId, { exportedCount });
        const onlyChannel = optStr(a, "channel_id");
        const candidates = onlyChannel === undefined
          ? measurement.candidates
          : measurement.candidates.filter((c) => c.channelId === onlyChannel);
        const rescued: string[] = [];
        for (const candidate of candidates) {
          const result = await exportKnowledge(root, guildId, candidate, now);
          if (result !== null) rescued.push(`${result.kind}: ${result.slug}`);
        }
        output = { rescued: rescued.length, items: rescued, note: rescued.length === 0 ? "nothing new to rescue" : "buried knowledge rescued to durable, exportable files outside Discord" };
        break;
      }
      case "surface_economy": {
        const channelId = reqStr(a, "channel_id");
        const exportedCount = await countDurableExports(root, guildId);
        const { measurement } = await witnessServer(transport, guildId, { exportedCount });
        await transport.createMessage(channelId, economyMessage(measurement));
        facts.push(tends(agentId, channelId));
        output = { posted: true, enclosure: measurement.enclosure };
        break;
      }
      case "recommend_to_moderators": {
        const matter = reqStr(a, "matter");
        const reason = reqStr(a, "reason");
        const notice = await adminNotice(`Human escalation: ${matter}\nReason: ${reason}`);
        output = { recommended: true, matter, reason, ...(notice === null ? { posted: false } : { adminNotice: notice }) };
        break;
      }
      default:
        return { toolRun: settle(call, "refused", "capability", false, undefined, `unhandled tool "${call.name}"`), facts: [], done: false };
    }

    return { toolRun: settle(call, "ok", "tool-call", true, output, undefined), facts: Object.freeze(facts), done: false };
  }

  return {
    async execute(call) {
      try {
        return await run(admitDispatchIntent(agentId, guildId, call));
      } catch (error) {
        if (error instanceof ArgError) {
          return { toolRun: settle(call, "refused", "arguments", false, undefined, error.message), facts: [], done: false };
        }
        return { toolRun: settle(call, "unsettled", "transport", true, undefined, (error as Error).message), facts: [], done: false };
      }
    },
    personas: () => Object.freeze([...personaRegistry.values()]),
  };
}

/** A compact, agent-readable digest of a measurement (for the tool output). */
function summarizeMeasurement(m: ServerMeasurement): JsonValue {
  const trapped = m.capital.filter((c) => !c.durable && c.score >= 0.15).sort((x, y) => y.score - x.score).slice(0, 4).map((c) => c.label);
  const durable = m.capital.filter((c) => c.durable && c.score >= 0.15).sort((x, y) => y.score - x.score).slice(0, 4).map((c) => c.label);
  const weak = m.criteria.filter((c) => c.status === "absent" || c.status === "weak").map((c) => c.criterion).slice(0, 8);
  return {
    enclosure: Math.round(m.enclosure * 100) / 100,
    dependency: Math.round(m.dependency * 100) / 100,
    buriedKnowledge: m.candidates.length,
    strongestTrapped: trapped,
    strongestDurable: durable,
    weakCriteria: weak,
    verdict: m.verdict,
  };
}

/** A legible, community-facing message of the server's political economy. */
function economyMessage(m: ServerMeasurement): MessageSpec {
  const pct = (n: number): string => `${Math.round(n * 100)}%`;
  const buried = m.candidates.length;
  return {
    embeds: [{
      title: "This server's political economy",
      description:
        "A read of who produces value here and who captures it, in the terms of " +
        "\"What Is the Capital of Discord?\". This is for the community to see — not a score to chase.",
      color: 0x5865f2,
      fields: [
        { name: "Platform-trapped capital", value: pct(m.enclosure), inline: true },
        { name: "Dependency (switching cost)", value: pct(m.dependency), inline: true },
        { name: "Knowledge buried in chat", value: `${buried} item(s)`, inline: true },
        { name: "What this means", value: m.verdict },
        { name: "What stays human", value: "Conflict mediation, care, ban appeals, crisis decisions, and governance remain with people — not this agent." },
      ],
      footer: "Discord captures dependency capital; you produce the social, affective, and community capital. Keep a durable copy outside.",
    }],
  };
}
