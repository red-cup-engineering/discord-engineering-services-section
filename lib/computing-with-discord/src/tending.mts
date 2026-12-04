/**
 * tending — the autonomous server-tending pulse.
 *
 * The continuous-operation layer: no ticking clock, a pulse fires once per
 * received gateway message (step automation, exactly as the openai-agents pulse
 * fires once per chat message). Each pulse hands the message and the server's
 * standing charter to the agentic loop (./loop), which decides on its own whether
 * and how to act — replying, opening channels, minting personas — and records the
 * run's findings and the topology it grew onto the shared @emsenn/computing-with-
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
} from "@emsenn/computing-with-openai-agents";
import { appendLog, dataMountRoot, type JsonValue } from "@emsenn/organizing-with-agents/mount";
import { findingLogEntry } from "@emsenn/organizing-with-agents/session";
import { mark, utterance } from "@emsenn/relating";
import { runDiscordAgent, type DiscordRunResult } from "./loop.mjs";
import { projectServerContext, renderServerContext } from "./context.mjs";
import type { Capability } from "./operations.mjs";
import type { GateMode } from "./policy.mjs";
import { discordRestTransport, type DiscordTransport } from "./transport.mjs";
import {
  connectGateway,
  type GatewayConnection,
  type GatewayEvent,
  type GuildMessageEvent,
  type InteractionEvent,
  type MemberJoinEvent,
} from "./gateway.mjs";
import { discordAgent } from "./topology.mjs";

/** The events a tended guild reacts to. */
export type TendEvent = GuildMessageEvent | MemberJoinEvent | InteractionEvent;

const PREFERRED = ["nvidia", "groq", "cerebras"] as const;

/** Configuration for an autonomously tended guild. */
export type TendConfig = Readonly<{
  /** The guild to operate. */
  guildId: string;
  /** The standing charter the agent pursues — what the server is for. */
  charter: string;
  /** Agent instance id; defaults to `discord-agent:<guildId>`. */
  agentId?: string;
  /** Chat endpoint ref; defaults to the first available (NVIDIA → Groq → Cerebras). */
  endpoint?: EndpointRef;
  /** Model id; defaults to the endpoint's default. */
  model?: string;
  /** Granted capabilities; defaults to full autonomy. */
  capabilities?: readonly Capability[];
  /** Max steps per pulse (default 12). */
  maxSteps?: number;
  /** Mount namespace; defaults to "discord-agent". */
  namespace?: string;
  /** Data mount root; defaults to <cwd>/data. */
  root?: string;
  /** Cost rates to stamp run cost events with. */
  cost?: CostRates;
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
}>;

/** The outcome of one pulse. */
export type TendResult = Readonly<{
  event: TendEvent;
  run: DiscordRunResult;
  logged: number;
}>;

function agentIdOf(config: TendConfig): string {
  return config.agentId ?? `discord-agent:${config.guildId}`;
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
    `decisions, or governance — use recommend_to_moderators for those. Act through ` +
    `tools, not prose. When you have done what this event warrants, call \`done\`.`
  );
}

function goalFor(event: TendEvent): string {
  switch (event.type) {
    case "message":
      return (
        `A new message arrived in channel ${event.channelId} from ${event.authorName} ` +
        `(user ${event.authorId}${event.authorBot ? ", a bot" : ""}):\n\n${event.content}\n\n` +
        `Decide whether and how to act on it, then call \`done\`.`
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

/**
 * Fire one pulse for a received message: run the agentic loop against the guild,
 * then log the message, the run summary, the run's findings, and a fact per
 * topology edge it grew. Returns the run and how many entries were logged, or
 * null when the message was skipped (a bot message, with ignoreBots on).
 */
export async function tendOnEvent(config: TendConfig, event: TendEvent): Promise<TendResult | null> {
  if ((config.ignoreBots ?? true) && isBotSource(event)) return null;

  const endpoint = resolveEndpoint(resolveEndpointRef(config));
  const model = config.model ?? defaultModelFor(endpoint);
  const infer = openaiAgentInfer(endpoint);
  const transport = config.transport ?? discordRestTransport({});
  const agentId = agentIdOf(config);
  const now = new Date().toISOString();

  const namespace = config.namespace ?? "discord-agent";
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

  const run = await runDiscordAgent(infer, transport, {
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
  });

  const entries: JsonValue[] = [
    { t: now, kind: "event", session: agentId, guild: config.guildId, event: event.type, channel: channelOf(event), actor: actorOf(event), content: eventContent(event) },
    { t: now, kind: "run", session: agentId, guild: config.guildId, stop: run.stop, steps: run.steps, regime: run.classification.regime, summary: run.summary, endpoint: endpoint.id, model },
    ...runFindings(run.run, { at: now }).map((finding) => findingLogEntry(finding, now)),
    { t: now, kind: "topology", session: agentId, guild: config.guildId, edgesGrown: run.facts.length } satisfies JsonValue,
  ];
  await appendLog(root, namespace, entries, now);

  return { event, run, logged: entries.length };
}

/** Back-compat alias: fire a pulse for a guild message specifically. */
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
  void discordAgent({ id: agentId, guildId: config.guildId });
  void utterance(mark(agentId), mark("discord-agent.tending"));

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

  const connection: GatewayConnection = connectGateway({
    onEvent: handle,
    ...(hooks.onReady === undefined ? {} : { onReady: hooks.onReady }),
    ...(hooks.onError === undefined ? {} : { onClose: (reason: string) => hooks.onError?.(new Error(reason)) }),
  });

  return { close: () => connection.close() };
}
