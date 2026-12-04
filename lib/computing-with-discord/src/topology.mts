/**
 * topology — the Discord server as a settled meme-topology carrier.
 *
 * A guild, its channels, roles, and webhook personas, and the agent operating
 * them, all admit onto the same @emsenn/relating meme floor the openai-agent
 * topology already uses. The operating agent IS an openai-agent (its term comes
 * from @emsenn/computing-with-openai-agents/topology), so a Discord agent and the
 * model/endpoint it runs on settle into one topology: the agent --operates--> a
 * guild, --tends--> channels, --posts-as--> personas, and the channels/roles/
 * personas sit --within--> their container. Pure: no transport, no token.
 */
import {
  mark,
  utterance,
  type UtteranceCarrier,
  type MemeTopologyFixedPointReadings,
  type SettlementFiltration,
} from "@emsenn/relating";
import { fixedPointReadingsOfUtterances, settleUtterances } from "@emsenn/animating";
import { openaiAgentTerm } from "@emsenn/computing-with-openai-agents/topology";

export type { UtteranceCarrier };

// ── term constructors ─────────────────────────────────────────────────────────
/** Namespaced mark for a guild: "discord.guild.<id>". */
export function guildTerm(id: string): string {
  return `discord.guild.${id}`;
}
/** Namespaced mark for a channel: "discord.channel.<id>". */
export function channelTerm(id: string): string {
  return `discord.channel.${id}`;
}
/** Namespaced mark for a role: "discord.role.<id>". */
export function roleTerm(id: string): string {
  return `discord.role.${id}`;
}
/** Namespaced mark for a webhook persona: "discord.persona.<id>". */
export function personaTerm(id: string): string {
  return `discord.persona.${id}`;
}
/** The operating agent's term — an openai-agent, so it shares the agent topology. */
export function discordAgentTerm(id: string): string {
  return openaiAgentTerm(id);
}

// ── predicate constructors ─────────────────────────────────────────────────────
/** agent --operates--> guild. */
export function operatesPredicate(): string {
  return "discord-agent.operates";
}
/** agent --tends--> channel. */
export function tendsPredicate(): string {
  return "discord-agent.tends";
}
/** agent --created--> entity (channel | role | persona). */
export function createdPredicate(): string {
  return "discord-agent.created";
}
/** agent --posts-as--> persona. */
export function postsAsPredicate(): string {
  return "discord-agent.posts-as";
}
/** channel|role|persona --within--> container. */
export function withinPredicate(): string {
  return "discord.within";
}

// ── carriers ──────────────────────────────────────────────────────────────────
/** Input for an agent operating a guild. */
export interface DiscordAgentInput {
  /** The agent instance id (also the openai-agent term). */
  readonly id: string;
  /** The guild it operates. */
  readonly guildId: string;
}

/** A settled Discord agent: its term, the guild it operates, and the utterance. */
export interface DiscordAgentCarrier {
  readonly kind: "discord-agent.carrier";
  readonly term: string;
  readonly id: string;
  readonly guildId: string;
  readonly utterances: readonly UtteranceCarrier[];
}

/** Build a DiscordAgentCarrier: the agent operates the guild. */
export function discordAgent(input: DiscordAgentInput): DiscordAgentCarrier {
  const term = discordAgentTerm(input.id);
  const utterances: UtteranceCarrier[] = [
    utterance(
      mark({ subject: term, object: guildTerm(input.guildId) }),
      mark(operatesPredicate()),
    ),
  ];
  return Object.freeze({
    kind: "discord-agent.carrier" as const,
    term,
    id: input.id,
    guildId: input.guildId,
    utterances: Object.freeze(utterances),
  });
}

/** A `within` edge: an entity sits within its container. */
export function within(entityTerm: string, containerTerm: string): UtteranceCarrier {
  return utterance(mark({ subject: entityTerm, object: containerTerm }), mark(withinPredicate()));
}

/** An agent --created--> entity edge. */
export function created(agentId: string, entityTerm: string): UtteranceCarrier {
  return utterance(mark({ subject: discordAgentTerm(agentId), object: entityTerm }), mark(createdPredicate()));
}

/** An agent --tends--> channel edge. */
export function tends(agentId: string, channelId: string): UtteranceCarrier {
  return utterance(mark({ subject: discordAgentTerm(agentId), object: channelTerm(channelId) }), mark(tendsPredicate()));
}

/** An agent --posts-as--> persona edge. */
export function postsAs(agentId: string, personaId: string): UtteranceCarrier {
  return utterance(mark({ subject: discordAgentTerm(agentId), object: personaTerm(personaId) }), mark(postsAsPredicate()));
}

// ── topology settlement ─────────────────────────────────────────────────────
/** A meme-topology carrier branded as the Discord server topology node. */
export interface DiscordTopologyCarrier {
  readonly kind: "discord.topology.carrier";
  readonly utterances: readonly UtteranceCarrier[];
  readonly settlement: SettlementFiltration;
  readonly fixedPointReadings: MemeTopologyFixedPointReadings;
  readonly _discordTopologyBrand: never;
}

/** Settle a set of utterances into a DiscordTopologyCarrier. */
export function induceDiscordTopology(utterances: readonly UtteranceCarrier[]): DiscordTopologyCarrier {
  const log = Object.freeze([...utterances]);
  return Object.freeze({
    kind: "discord.topology.carrier" as const,
    utterances: log,
    settlement: settleUtterances(log),
    fixedPointReadings: fixedPointReadingsOfUtterances(log),
  }) as DiscordTopologyCarrier;
}

/** Extend a settled topology carrier with delta utterances, re-settling. */
export function extendDiscordTopology(
  carrier: DiscordTopologyCarrier,
  delta: readonly UtteranceCarrier[],
): DiscordTopologyCarrier {
  return induceDiscordTopology([...carrier.utterances, ...delta]);
}
