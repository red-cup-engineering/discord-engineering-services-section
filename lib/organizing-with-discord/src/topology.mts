/**
 * topology — the Discord server as a settled meme-topology carrier.
 *
 * A guild, its channels, roles, and webhook personas, and the organizer operating
 * them, all admit onto the same @emsenn/relating meme floor the openai-agent
 * topology already uses. The operating agent IS an openai-agent (its term comes
 * from @emsenn/organizing-with-openai-agents/topology), so a Discord organizer and the
 * model/endpoint it runs on settle into one topology: the organizer --operates--> a
 * guild, --tends--> channels, --posts-as--> personas, and the channels/roles/
 * personas sit --within--> their container. Pure: no transport, no token.
 */
import { action, carrierFrom, mark, tm, utterance, type FromSchema, type UtteranceCarrier, type MemeTopologyFixedPointReadings, type SettlementFiltration } from "@emsenn/relating";

import { fixedPointReadingsOfUtterances, settleUtterances } from "@emsenn/animating";
import { openaiAgentTerm } from "@emsenn/organizing-with-openai-agents/topology";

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
export function discordOrganizerTerm(id: string): string {
  return openaiAgentTerm(id);
}

// ── predicate constructors ─────────────────────────────────────────────────────
/** organizer --operates--> guild. */
export function operatesPredicate(): string {
  return "discord.organizer.operates";
}
/** organizer --tends--> channel. */
export function tendsPredicate(): string {
  return "discord.organizer.tends";
}
/** organizer --created--> entity (channel | role | persona). */
export function createdPredicate(): string {
  return "discord.organizer.created";
}
/** organizer --posts-as--> persona. */
export function postsAsPredicate(): string {
  return "discord.organizer.posts-as";
}
/** channel|role|persona --within--> container. */
export function withinPredicate(): string {
  return "discord.within";
}

// ── carriers ──────────────────────────────────────────────────────────────────
/** Input for an organizer operating a guild. */
export const DiscordOrganizerInputSchema = { "$id": "organizing/discord/topology/organizer-input", "title": "DiscordOrganizerInput", "additionalProperties": false, type: "object", required: ["id", "guildId"], properties: { "id": { type: "string", "minLength": 1 }, "guildId": { type: "string", "minLength": 1 } } } as const;

export type DiscordOrganizerInput = FromSchema<typeof DiscordOrganizerInputSchema>;

export const discordOrganizerInputCarrier = carrierFrom(DiscordOrganizerInputSchema);

/** A settled Discord organizer: its term, the guild it operates, and the utterance. */
export const DiscordOrganizerCarrierSchema = { "$id": "organizing/discord/topology/organizer", "title": "DiscordOrganizerCarrier", "additionalProperties": false, type: "object", required: ["kind", "term", "id", "guildId", "utterances"], properties: { "kind": { const: "discord.organizer.carrier" }, "term": { type: "string", "minLength": 1 }, "id": { type: "string", "minLength": 1 }, "guildId": { type: "string", "minLength": 1 }, "utterances": { type: "array", items: {} } } } as const;

export type DiscordOrganizerCarrier = FromSchema<typeof DiscordOrganizerCarrierSchema> & Readonly<{
  utterances: readonly UtteranceCarrier[];
}>;

export const discordOrganizerCarrier = carrierFrom(DiscordOrganizerCarrierSchema);

export const canonicalizeDiscordOrganizerAction = action({
  verb: "organizing.discord.topology.canonicalize-organizer",
  summary: "Canonicalize an admitted Discord organizer topology carrier through the relational IR.",
  description: "Domain and codomain: a DiscordOrganizerCarrier. Body: the CHL identity term.",
  domain: discordOrganizerCarrier,
  codomain: discordOrganizerCarrier,
  runTerm: tm.lam(tm.var(0)),
});

/** Build a DiscordOrganizerCarrier: the organizer operates the guild. */
export function discordOrganizer(input: DiscordOrganizerInput): DiscordOrganizerCarrier {
  const admitted = discordOrganizerInputCarrier.assert(input, "discord organizer input") as DiscordOrganizerInput;
  const term = discordOrganizerTerm(admitted.id);
  const utterances: UtteranceCarrier[] = [
    utterance(
      mark({ subject: term, object: guildTerm(admitted.guildId) }),
      mark(operatesPredicate()),
    ),
  ];
  const value = {
    kind: "discord.organizer.carrier" as const,
    term,
    id: admitted.id,
    guildId: admitted.guildId,
    utterances: Object.freeze(utterances),
  };
  return discordOrganizerCarrier.assert(value, "discord organizer") as DiscordOrganizerCarrier;
}

/** A `within` edge: an entity sits within its container. */
export function within(entityTerm: string, containerTerm: string): UtteranceCarrier {
  return utterance(mark({ subject: entityTerm, object: containerTerm }), mark(withinPredicate()));
}

/** An organizer --created--> entity edge. */
export function created(agentId: string, entityTerm: string): UtteranceCarrier {
  return utterance(mark({ subject: discordOrganizerTerm(agentId), object: entityTerm }), mark(createdPredicate()));
}

/** An organizer --tends--> channel edge. */
export function tends(agentId: string, channelId: string): UtteranceCarrier {
  return utterance(mark({ subject: discordOrganizerTerm(agentId), object: channelTerm(channelId) }), mark(tendsPredicate()));
}

/** An organizer --posts-as--> persona edge. */
export function postsAs(agentId: string, personaId: string): UtteranceCarrier {
  return utterance(mark({ subject: discordOrganizerTerm(agentId), object: personaTerm(personaId) }), mark(postsAsPredicate()));
}

// ── topology settlement ─────────────────────────────────────────────────────
/** A meme-topology carrier branded as the Discord server topology node. */
export const DiscordTopologyCarrierSchema = { "$id": "organizing/discord/topology/topology", "title": "DiscordTopologyCarrier", "additionalProperties": false, type: "object", required: ["kind", "utterances", "settlement", "fixedPointReadings"], properties: { "kind": { const: "discord.topology.carrier" }, "utterances": { type: "array", items: {} }, "settlement": {}, "fixedPointReadings": {} } } as const;

export type DiscordTopologyCarrier = FromSchema<typeof DiscordTopologyCarrierSchema> & Readonly<{
  utterances: readonly UtteranceCarrier[];
  settlement: SettlementFiltration;
  fixedPointReadings: MemeTopologyFixedPointReadings;
  _discordTopologyBrand: never;
}>;

export const discordTopologyCarrier = carrierFrom(DiscordTopologyCarrierSchema);

/** Settle a set of utterances into a DiscordTopologyCarrier. */
export function induceDiscordTopology(utterances: readonly UtteranceCarrier[]): DiscordTopologyCarrier {
  const log = Object.freeze([...utterances]);
  const value = {
    kind: "discord.topology.carrier" as const,
    utterances: log,
    settlement: settleUtterances(log),
    fixedPointReadings: fixedPointReadingsOfUtterances(log),
  };
  return discordTopologyCarrier.assert(value, "discord topology") as DiscordTopologyCarrier;
}

/** Extend a settled topology carrier with delta utterances, re-settling. */
export function extendDiscordTopology(
  carrier: DiscordTopologyCarrier,
  delta: readonly UtteranceCarrier[],
): DiscordTopologyCarrier {
  return induceDiscordTopology([...carrier.utterances, ...delta]);
}

export const discordTopologyActions = Object.freeze([
  canonicalizeDiscordOrganizerAction,
]);
