/**
 * tending — the autonomous server-tending pulse.
 *
 * The continuous-operation layer: no ticking clock, a pulse fires once per
 * received gateway message (step automation, exactly as the openai-agents pulse
 * fires once per chat message). Each pulse hands the message and the server's
 * standing charter to the agentic loop (./loop), which decides on its own whether
 * and how to act — replying, opening channels, minting personas — and records the
 * run's findings and the topology it grew onto the shared @emsenn/organizing-with-
 * agents data mount, in the SAME finding vocabulary the coding agents use, so a
 * server's memory recalls alongside them.
 *
 * `tendGuild` wires the gateway to the pulse and runs a guild autonomously until
 * closed; `tendOnMessage` is the single pulse, usable standalone (and against the
 * in-memory transport) without a live socket.
 */
import {
  defaultModelFor,
  firstAvailableEndpoint,
  openaiAgentInfer,
  resolveEndpoint,
  runFindings,
  type CostRates,
  type EndpointRef,
  type OpenaiAgentInfer,
} from "@emsenn/organizing-with-openai-agents";
import { appendLog, dataMountRoot, type JsonValue } from "@emsenn/organizing-with-agents/mount";
import { findingLogEntry } from "@emsenn/organizing-with-agents/session";
import { mark, utterance } from "@emsenn/relating";
import { runCost } from "@emsenn/organizing-with-llm-agents/running";
import { runDiscordOrganizer, type DiscordOrganizingResult } from "./loop.mjs";
import { projectServerContext, renderServerContext } from "./context.mjs";
import type { Capability } from "./operations.mjs";
import type { GateMode } from "./policy.mjs";
import { discordRestTransport, type DiscordTransport } from "./transport.mjs";
import {
  connectGateway,
  type GatewayConnection,
  type GatewayEvent,
  type GatewayOptions,
  type GuildMessageEvent,
  type InteractionEvent,
  type MemberJoinEvent,
} from "./gateway.mjs";
import { discordOrganizer } from "./topology.mjs";
import type { MembershipService } from "./membership.mjs";

/** The events a tended guild reacts to. */
export type TendEvent = GuildMessageEvent | MemberJoinEvent | InteractionEvent;

const PREFERRED = ["nvidia", "groq", "cerebras"] as const;

/** Configuration for an autonomously tended guild. */
export type TendConfig = Readonly<{
  /** The guild to operate. */
  guildId: string;
  /** The standing charter the agent pursues — what the server is for. */
  charter: string;
  /** Agent instance id; defaults to `discord-organizer:<guildId>`. */
  agentId?: string;
  /** Chat endpoint ref; defaults to the first available (NVIDIA → Groq → Cerebras). */
  endpoint?: EndpointRef;
  /** Model id; defaults to the endpoint's default. */
  model?: string;
  /** Granted capabilities; defaults to full autonomy. */
  capabilities?: readonly Capability[];
  /** Max steps per pulse (default 12). */
  maxSteps?: number;
  /** Mount namespace; defaults to "discord-organizer". */
  namespace?: string;
  /** Data mount root; defaults to <cwd>/data. */
  root?: string;
  /** Cost rates to stamp run cost events with. */
  cost?: CostRates;
  /** Inference override for tests or embedded hosts; live runs normally use endpoint. */
  infer?: OpenaiAgentInfer;
  /** Optional membership service backing membership checkout tools. */
  membership?: MembershipService;
  /** Optional admin channel where human-only recommendations are posted. */
  adminChannelId?: string;
  /** Optional Discord user id to mention in the admin channel. */
  adminUserId?: string;
  /** Skip messages from bots (including self) to avoid feedback loops (default true). */
  ignoreBots?: boolean;
  /** Ground each pulse in a settled, budget-bounded context suit (default true) so
   *  the agent answers from what it has seen, not from a blank slate. */
  recall?: boolean;
  /** Token budget for the context suit (default 1200), as the manifold bounds its. */
  contextBudget?: number;
  /** The automate/keep-human boundary mode (capital.md §12); default "enforce". */
  gate?: GateMode;
  /** Transport override (e.g. the in-memory guild for a dry run); defaults to live REST. */
  transport?: DiscordTransport;
  /** Gateway connector override for tests or embedded hosts; defaults to the live Discord gateway. */
  gateway?: (options: GatewayOptions) => GatewayConnection;
}>;

/** The outcome of one pulse. */
export type TendResult = Readonly<{
  event: TendEvent;
  run: DiscordOrganizingResult;
  logged: number;
  cost: TendCostSummary;
  autoReply?: Readonly<{ channelId: string; messageId: string; content: string }>;
}>;

/** A compact cost projection for one tended Discord pulse. */
export type TendCostSummary = Readonly<{
  events: number;
  settlementFuel: number;
  dollars: number;
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
}>;

function agentIdOf(config: TendConfig): string {
  return config.agentId ?? `discord-organizer:${config.guildId}`;
}

function resolveEndpointRef(config: TendConfig): EndpointRef {
  if (config.endpoint !== undefined) return config.endpoint;
  const available = firstAvailableEndpoint({ prefer: PREFERRED });
  if (available === null) {
    throw new Error("tending: no endpoint key present (set NVIDIA_API_KEY / GROQ_API_KEY / CEREBRAS_API_KEY / OPENAI_API_KEY or pass endpoint)");
  }
  return available.endpoint;
}

function systemFor(config: TendConfig): string {
  return (
    `You are the autonomous steward of a Discord server, acting for its community — ` +
    `not for the platform. The server's charter:\n\n${config.charter}\n\n` +
    `React to each event in service of that charter AND of the community's standing ` +
    `interest in not being enclosed: where it helps, measure_server to see who ` +
    `produces value and who captures it, rescue_knowledge to move buried rules, FAQs, ` +
    `decisions, and histories out of Discord's weak archive into durable form the ` +
    `community owns, and surface_economy to show members what you found. You may send ` +
    `messages, create channels/roles/threads/personas, schedule, and ease onboarding — ` +
    `but never farm engagement or deepen dependency, and stay proportionate: not every ` +
    `event needs an action. Never take on conflict mediation, care, ban appeals, crisis ` +
    `decisions, or governance — use recommend_to_moderators for those. On ordinary user ` +
    `messages that warrant a public answer, reply with send_message to the source channel. ` +
    `If no action is warranted, call \`done\`. If you produce final prose without a tool ` +
    `call, the tending boundary will treat that prose as a channel reply, so reserve plain ` +
    `final prose for text that is safe to post publicly.`
  );
}

function goalFor(event: TendEvent): string {
  switch (event.type) {
    case "message":
      return (
        `A new message arrived in channel ${event.channelId} from ${event.authorName} ` +
        `(user ${event.authorId}${event.authorBot ? ", a bot" : ""}):\n\n${event.content}\n\n` +
        `If a reply is warranted, post it to channel ${event.channelId} with send_message. ` +
        `If no action is warranted, call \`done\`.`
      );
    case "member-join":
      return (
        `A new member joined: ${event.userName} (user ${event.userId}). Welcome them ` +
        `per the charter — e.g. a greeting, a role, a DM, or a pointer to where to start — ` +
        `then call \`done\`.`
      );
    case "interaction":
      return (
        `You received an interaction (type ${event.interactionType}) from ${event.userName} ` +
        `in channel ${event.channelId}. ` +
        (event.commandName !== null ? `They invoked the /${event.commandName} command. ` : "") +
        (event.customId !== null ? `They activated component "${event.customId}"${event.values.length ? ` with values ${event.values.join(", ")}` : ""}. ` : "") +
        `Respond with respond_interaction (interaction_id ${event.interactionId}, ` +
        `interaction_token ${event.interactionToken}), then call \`done\`.`
      );
  }
}

function isBotSource(event: TendEvent): boolean {
  if (event.type === "message") return event.authorBot;
  if (event.type === "member-join") return event.bot;
  return false;
}

function channelOf(event: TendEvent): string {
  return event.type === "member-join" ? "" : event.channelId;
}

function actorOf(event: TendEvent): string {
  return event.type === "message" ? event.authorName : event.userName;
}

/** What the agent should remember of this event, as a line for the log/recall. */
function eventContent(event: TendEvent): string {
  if (event.type === "message") return event.content;
  if (event.type === "member-join") return `${event.userName} joined`;
  if (event.commandName !== null) return `/${event.commandName}`;
  return event.customId ?? "(interaction)";
}

const DISCORD_REPLY_TOOLS = new Set([
  "send_message",
  "send_dm",
  "respond_interaction",
  "post_as_persona",
  "surface_economy",
]);

function runAlreadyPosted(run: DiscordOrganizingResult): boolean {
  return run.run.turns.some((turn) =>
    turn.toolRuns.some((toolRun) =>
      toolRun.ran && toolRun.status === "ok" && DISCORD_REPLY_TOOLS.has(toolRun.call.name)
    )
  );
}

function plainReplyContent(run: DiscordOrganizingResult): string | null {
  if (run.stop !== "final-answer" || run.summary === null || runAlreadyPosted(run)) return null;
  const trimmed = run.summary.trim();
  if (trimmed.length === 0) return null;
  return trimmed.length <= 1900 ? trimmed : `${trimmed.slice(0, 1897)}...`;
}

function costSummary(run: DiscordOrganizingResult): TendCostSummary {
  const cost = runCost(run.run);
  return {
    events: run.run.costEvents.length,
    settlementFuel: cost.settlementFuel,
    dollars: cost.dollars,
    inputTokens: cost.tokens.input,
    outputTokens: cost.tokens.output,
    totalTokens: cost.tokens.input + cost.tokens.output,
  };
}

function discordMessageLogEntry(agentId: string, event: GuildMessageEvent, now: string): JsonValue {
  return {
    t: now,
    kind: "discord-message",
    session: agentId,
    guild: event.guildId,
    channel: event.channelId,
    message: event.messageId,
    author: event.authorId,
    actor: event.authorName,
    authorBot: event.authorBot,
    content: event.content,
    contentPresent: event.content.length > 0,
  } satisfies JsonValue;
}

async function recordIngress(config: TendConfig, event: TendEvent, now: string, agentId: string): Promise<number> {
  if (event.type !== "message") return 0;
  const namespace = config.namespace ?? "discord-organizer";
  const root = dataMountRoot(config.root === undefined ? {} : { root: config.root });
  await appendLog(root, namespace, [discordMessageLogEntry(agentId, event, now)], now);
  return 1;
}

/**
 * Fire one pulse for a received message: run the agentic loop against the guild,
 * first ingesting the raw Discord message, then log the run summary, the run's
 * findings, and a fact per topology edge it grew. Returns the run and how many
 * entries were logged, or null when the message was skipped (a bot message, with
 * ignoreBots on). Skipped messages are still ingested.
 */
export async function tendOnEvent(config: TendConfig, event: TendEvent): Promise<TendResult | null> {
  const agentId = agentIdOf(config);
  const now = new Date().toISOString();
  await recordIngress(config, event, now, agentId);
  if ((config.ignoreBots ?? true) && isBotSource(event)) return null;

  const endpoint = config.infer !== undefined && config.endpoint === undefined
    ? null
    : resolveEndpoint(resolveEndpointRef(config));
  const model = config.model ?? (endpoint === null ? "injected" : defaultModelFor(endpoint));
  const infer = config.infer ?? openaiAgentInfer(endpoint ?? resolveEndpoint(resolveEndpointRef(config)));
  const transport = config.transport ?? discordRestTransport({});

  const namespace = config.namespace ?? "discord-organizer";
  const root = dataMountRoot(config.root === undefined ? {} : { root: config.root });
  const rawRoot = config.root ?? `${process.cwd()}/data`;
  let system = systemFor(config);
  if (config.recall ?? true) {
    const suit = await projectServerContext({
      root: rawRoot,
      namespace,
      guildId: config.guildId,
      intent: eventContent(event),
      ...(config.contextBudget === undefined ? {} : { budget: config.contextBudget }),
      ...(event.type === "message" && event.content.includes("?") ? { openQuestions: [event.content] } : {}),
    });
    const grounding = renderServerContext(suit);
    if (grounding.length > 0) system = `${system}\n\n${grounding}`;
  }

  const run = await runDiscordOrganizer(infer, transport, {
    id: agentId,
    guildId: config.guildId,
    goal: goalFor(event),
    system,
    model,
    ...(config.capabilities === undefined ? {} : { capabilities: config.capabilities }),
    ...(config.maxSteps === undefined ? {} : { maxSteps: config.maxSteps }),
    ...(config.cost === undefined ? {} : { cost: config.cost }),
    ...(config.root === undefined ? {} : { root: config.root }),
    ...(config.gate === undefined ? {} : { gate: config.gate }),
    ...(config.membership === undefined ? {} : { membership: config.membership }),
    ...(config.adminChannelId === undefined ? {} : { adminChannelId: config.adminChannelId }),
    ...(config.adminUserId === undefined ? {} : { adminUserId: config.adminUserId }),
  });
  const cost = costSummary(run);

  let autoReply: Readonly<{ channelId: string; messageId: string; content: string }> | null = null;
  if (event.type === "message") {
    const replyContent = plainReplyContent(run);
    if (replyContent !== null) {
      const message = await transport.createMessage(event.channelId, replyContent);
      autoReply = { channelId: event.channelId, messageId: message.id, content: replyContent };
    }
  }

  const entries: JsonValue[] = [
    { t: now, kind: "event", session: agentId, guild: config.guildId, event: event.type, channel: channelOf(event), actor: actorOf(event), content: eventContent(event) },
    { t: now, kind: "run", session: agentId, guild: config.guildId, stop: run.stop, steps: run.steps, regime: run.classification.regime, summary: run.summary, endpoint: endpoint?.id ?? "injected", model },
    { t: now, kind: "cost", session: agentId, guild: config.guildId, ...cost } satisfies JsonValue,
    ...runFindings(run.run, { at: now }).map((finding) => findingLogEntry(finding, now)),
    ...(autoReply === null ? [] : [{ t: now, kind: "reply", session: agentId, guild: config.guildId, channel: autoReply.channelId, message: autoReply.messageId, content: autoReply.content } satisfies JsonValue]),
    { t: now, kind: "topology", session: agentId, guild: config.guildId, edgesGrown: run.facts.length } satisfies JsonValue,
  ];
  await appendLog(root, namespace, entries, now);

  return { event, run, logged: entries.length, cost, ...(autoReply === null ? {} : { autoReply }) };
}

/** Fire a pulse for a guild message specifically. */
export async function tendOnMessage(config: TendConfig, event: GuildMessageEvent): Promise<TendResult | null> {
  return tendOnEvent(config, event);
}

/** A handle on an autonomously tended guild. */
export interface TendingGuild {
  /** Stop tending and close the gateway. */
  close(): void;
}

/**
 * Tend a guild autonomously: open the gateway, and on each guild message fire a
 * pulse. Pulses are serialized (one agentic run at a time) so the agent never
 * races itself. The standing topology fact — the agent operates this guild — is
 * recorded once at startup. Returns immediately with a handle to stop.
 */
export function tendGuild(
  config: TendConfig,
  hooks: Readonly<{ onPulse?: (result: TendResult) => void; onError?: (error: Error) => void; onReady?: (selfUserId: string) => void }> = {},
): TendingGuild {
  const agentId = agentIdOf(config);
  // Record the standing operates-edge so the agent and guild sit in one topology.
  void discordOrganizer({ id: agentId, guildId: config.guildId });
  void utterance(mark(agentId), mark("discord.organizer.tending"));

  let chain: Promise<void> = Promise.resolve();
  const handle = (event: GatewayEvent): void => {
    if (event.type === "dispatch" || event.guildId !== config.guildId) return;
    chain = chain
      .then(async () => {
        const result = await tendOnEvent(config, event);
        if (result !== null) hooks.onPulse?.(result);
      })
      .catch((error: unknown) => hooks.onError?.(error as Error));
  };

  const connect = config.gateway ?? connectGateway;
  const connection: GatewayConnection = connect({
    onEvent: handle,
    ...(hooks.onReady === undefined ? {} : { onReady: hooks.onReady }),
    ...(hooks.onError === undefined ? {} : { onClose: (reason: string) => hooks.onError?.(new Error(reason)) }),
  });

  return { close: () => connection.close() };
}
