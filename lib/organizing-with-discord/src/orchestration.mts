/**
 * orchestration - a Discord community's standing agentic operating charter.
 *
 * The loop can already tend a guild event-by-event. This module names the richer
 * thing a real community needs: public positioning, brand boundaries, source
 * streams, agent roles, membership lanes, and cadences. It is intentionally a
 * carrier, not just prompt text, so downstream sites can publish, inspect, and
 * project their Discord operating model into the same IR as guild facts.
 */

import { action, carrierFrom, carrierToTerm, tm, type FromSchema, type Tm } from "@emsenn/relating";
import { requireJsonValue } from "@emsenn/relating/writing";
import { CapabilitySchema, type Capability } from "./algebra/index.mjs";

export const OrchestrationAccessSchema = { "title": "DiscordOrchestrationAccess", anyOf: [{ const: "public" }, { const: "member" }, { const: "staff" }] } as const;

export const OrchestrationSourceKindSchema = { "title": "DiscordOrchestrationSourceKind", anyOf: [{ const: "member-report" }, { const: "meme-stream" }, { const: "newswire" }, { const: "knowledge-vault" }, { const: "archive" }, { const: "moderator-note" }] } as const;

export const OrchestrationBrandBoundarySchema = { "$id": "organizing/discord/orchestration/brand-boundary", "title": "DiscordOrchestrationBrandBoundary", "additionalProperties": false, type: "object", required: ["publicName", "publicSeparation", "internalSharedSystems", "rule"], properties: { "publicName": { type: "string", "minLength": 1 }, "publicSeparation": { type: "array", items: { type: "string", "minLength": 1 } }, "internalSharedSystems": { type: "array", items: { type: "string", "minLength": 1 } }, "rule": { type: "string", "minLength": 1 } } } as const;

export const OrchestrationAgentRoleSchema = { "$id": "organizing/discord/orchestration/agent-role", "title": "DiscordOrchestrationAgentRole", "additionalProperties": false, type: "object", required: ["id", "name", "remit", "posture", "capabilities", "channels", "humanBoundary"], properties: { "id": { type: "string", "minLength": 1 }, "name": { type: "string", "minLength": 1 }, "remit": { type: "string", "minLength": 1 }, "posture": { type: "string", "minLength": 1 }, "capabilities": { type: "array", items: CapabilitySchema }, "channels": { type: "array", items: { type: "string", "minLength": 1 } }, "humanBoundary": { type: "array", items: { type: "string", "minLength": 1 } } } } as const;

export const OrchestrationLaneSchema = { "$id": "organizing/discord/orchestration/lane", "title": "DiscordOrchestrationLane", "additionalProperties": false, type: "object", required: ["id", "name", "access", "purpose", "sourceKinds", "channelHint", "cadence", "output"], properties: { "id": { type: "string", "minLength": 1 }, "name": { type: "string", "minLength": 1 }, "access": OrchestrationAccessSchema, "purpose": { type: "string", "minLength": 1 }, "sourceKinds": { type: "array", items: OrchestrationSourceKindSchema }, "channelHint": { type: "string", "minLength": 1 }, "cadence": { type: "string", "minLength": 1 }, "output": { type: "string", "minLength": 1 } } } as const;

export const OrchestrationSourceStreamSchema = { "$id": "organizing/discord/orchestration/source-stream", "title": "DiscordOrchestrationSourceStream", "additionalProperties": false, type: "object", required: ["id", "name", "kind", "mount", "use", "publicAttribution"], properties: { "id": { type: "string", "minLength": 1 }, "name": { type: "string", "minLength": 1 }, "kind": OrchestrationSourceKindSchema, "mount": { type: "string", "minLength": 1 }, "use": { type: "string", "minLength": 1 }, "publicAttribution": { type: "string", "minLength": 1 } } } as const;

export const OrchestrationCadenceSchema = { "$id": "organizing/discord/orchestration/cadence", "title": "DiscordOrchestrationCadence", "additionalProperties": false, type: "object", required: ["id", "trigger", "action"], properties: { "id": { type: "string", "minLength": 1 }, "trigger": { type: "string", "minLength": 1 }, "action": { type: "string", "minLength": 1 } } } as const;

export const DiscordOrchestrationProfileSchema = { "$id": "organizing/discord/orchestration/profile", "title": "DiscordOrchestrationProfile", "additionalProperties": false, type: "object", required: ["id", "guildId", "charter", "audience", "brandBoundary", "roles", "lanes", "sourceStreams", "cadences", "escalation"], properties: { "id": { type: "string", "minLength": 1 }, "guildId": { type: "string", "minLength": 1 }, "charter": { type: "string", "minLength": 1 }, "audience": { type: "array", items: { type: "string", "minLength": 1 } }, "brandBoundary": OrchestrationBrandBoundarySchema, "roles": { type: "array", items: OrchestrationAgentRoleSchema }, "lanes": { type: "array", items: OrchestrationLaneSchema }, "sourceStreams": { type: "array", items: OrchestrationSourceStreamSchema }, "cadences": { type: "array", items: OrchestrationCadenceSchema }, "escalation": { type: "array", items: { type: "string", "minLength": 1 } } } } as const;

export type OrchestrationAccess = FromSchema<typeof OrchestrationAccessSchema>;
export type OrchestrationSourceKind = FromSchema<typeof OrchestrationSourceKindSchema>;
export type OrchestrationBrandBoundary = FromSchema<typeof OrchestrationBrandBoundarySchema>;
export type OrchestrationAgentRole = FromSchema<typeof OrchestrationAgentRoleSchema>;
export type OrchestrationLane = FromSchema<typeof OrchestrationLaneSchema>;
export type OrchestrationSourceStream = FromSchema<typeof OrchestrationSourceStreamSchema>;
export type OrchestrationCadence = FromSchema<typeof OrchestrationCadenceSchema>;
export type DiscordOrchestrationProfile = FromSchema<typeof DiscordOrchestrationProfileSchema>;

export const discordOrchestrationProfileCarrier = carrierFrom(DiscordOrchestrationProfileSchema);

export const canonicalizeDiscordOrchestrationProfileAction = action({
  verb: "organizing.discord.canonicalize-orchestration-profile",
  summary: "Canonicalize an admitted Discord orchestration profile through the relational IR.",
  description: "Domain and codomain: a DiscordOrchestrationProfile carrier. Body: the CHL identity term.",
  domain: discordOrchestrationProfileCarrier,
  codomain: discordOrchestrationProfileCarrier,
  runTerm: tm.lam(tm.var(0)),
});

export function discordOrchestrationProfile(input: DiscordOrchestrationProfile): DiscordOrchestrationProfile {
  return discordOrchestrationProfileCarrier.assert(input, "discord orchestration profile") as DiscordOrchestrationProfile;
}

export function discordOrchestrationProfileTerm(input: DiscordOrchestrationProfile): Tm {
  return carrierToTerm(requireJsonValue(discordOrchestrationProfile(input), "discord orchestration profile"));
}

export type OrchestrationDigest = Readonly<{
  id: string;
  guildId: string;
  lanes: number;
  roles: number;
  sourceStreams: number;
  publicLanes: readonly string[];
  memberLanes: readonly string[];
  staffLanes: readonly string[];
  sharedSystems: readonly string[];
  publicSeparation: readonly string[];
}>;

export function summarizeOrchestrationProfile(input: DiscordOrchestrationProfile): OrchestrationDigest {
  const profile = discordOrchestrationProfile(input);
  const laneNames = (access: OrchestrationAccess): readonly string[] =>
    Object.freeze(profile.lanes.filter((lane) => lane.access === access).map((lane) => lane.name));
  return Object.freeze({
    id: profile.id,
    guildId: profile.guildId,
    lanes: profile.lanes.length,
    roles: profile.roles.length,
    sourceStreams: profile.sourceStreams.length,
    publicLanes: laneNames("public"),
    memberLanes: laneNames("member"),
    staffLanes: laneNames("staff"),
    sharedSystems: Object.freeze([...profile.brandBoundary.internalSharedSystems]),
    publicSeparation: Object.freeze([...profile.brandBoundary.publicSeparation]),
  });
}

export function renderOrchestrationSystem(input: DiscordOrchestrationProfile): string {
  const profile = discordOrchestrationProfile(input);
  const roles = profile.roles
    .map((role) => `- ${role.name}: ${role.remit} Posture: ${role.posture}`)
    .join("\n");
  const lanes = profile.lanes
    .map((lane) => `- ${lane.name} (${lane.access}, ${lane.channelHint}): ${lane.purpose} Output: ${lane.output}`)
    .join("\n");
  const cadences = profile.cadences
    .map((cadence) => `- ${cadence.trigger}: ${cadence.action}`)
    .join("\n");
  const streams = profile.sourceStreams
    .map((stream) => `- ${stream.name} (${stream.kind}, ${stream.mount}): ${stream.use} Attribution: ${stream.publicAttribution}`)
    .join("\n");
  return [
    `Community charter: ${profile.charter}`,
    `Audience signals: ${profile.audience.join("; ")}`,
    `Public boundary: ${profile.brandBoundary.rule}`,
    `Publicly separate from: ${profile.brandBoundary.publicSeparation.join(", ")}`,
    `Internally shared systems: ${profile.brandBoundary.internalSharedSystems.join(", ")}`,
    "Agent roles:",
    roles,
    "Lanes:",
    lanes,
    "Source streams:",
    streams,
    "Cadences:",
    cadences,
    `Escalate to people: ${profile.escalation.join("; ")}`,
  ].join("\n");
}

export function roleCapabilities(role: OrchestrationAgentRole): readonly Capability[] {
  return Object.freeze([...role.capabilities]);
}
