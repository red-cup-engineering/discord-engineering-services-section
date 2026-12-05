/**
 * @emsenn/organizing-with-discord/algebra - TypeBox carriers for Discord
 * organizing and their relational IR identity actions.
 */

import { action, carrierFrom, carrierToTerm, tm, type FromSchema, type Tm } from "@emsenn/relating";
import { requireJsonValue } from "@emsenn/relating/writing";
import { ToolCallSchema, ToolDefinitionSchema } from "@emsenn/organizing-with-agents/algebra";

export const CAPABILITIES = Object.freeze([
  "read",
  "message",
  "manage-messages",
  "manage-channels",
  "manage-roles",
  "manage-personas",
  "manage-commands",
  "manage-memberships",
  "moderate",
  "measure",
] as const);

export const CapabilitySchema = { "$id": "organizing/discord/algebra/capability", "title": "DiscordOrganizingCapability", anyOf: [{ const: "read" }, { const: "message" }, { const: "manage-messages" }, { const: "manage-channels" }, { const: "manage-roles" }, { const: "manage-personas" }, { const: "manage-commands" }, { const: "manage-memberships" }, { const: "moderate" }, { const: "measure" }] } as const;

export type Capability = FromSchema<typeof CapabilitySchema>;

export const DiscordCapabilityGrantSchema = { "$id": "organizing/discord/algebra/capability-grant", "title": "DiscordCapabilityGrant", "additionalProperties": false, type: "object", required: ["capabilities"], properties: { "capabilities": { type: "array", items: CapabilitySchema } } } as const;

export const DiscordEmbedFieldSchema = { "$id": "organizing/discord/algebra/embed-field", "title": "DiscordEmbedField", "additionalProperties": false, type: "object", required: ["name", "value"], properties: { "name": { type: "string" }, "value": { type: "string" }, "inline": { type: "boolean" } } } as const;

export const DiscordEmbedSchema = { "$id": "organizing/discord/algebra/embed", "title": "DiscordEmbed", "additionalProperties": false, type: "object", properties: { "title": { type: "string" }, "description": { type: "string" }, "color": { type: "integer", "minimum": 0 }, "url": { type: "string" }, "fields": { type: "array", items: DiscordEmbedFieldSchema }, "footer": { type: "string" }, "imageUrl": { type: "string" }, "thumbnailUrl": { type: "string" } } } as const;

export const DiscordButtonSchema = { "$id": "organizing/discord/algebra/button", "title": "DiscordButton", "additionalProperties": false, type: "object", required: ["label"], properties: { "label": { type: "string", "minLength": 1 }, "customId": { type: "string", "minLength": 1 }, "style": { type: "integer", "minimum": 1, "maximum": 5 }, "url": { type: "string" }, "emoji": { type: "string" }, "disabled": { type: "boolean" } } } as const;

export const DiscordSelectOptionSchema = { "$id": "organizing/discord/algebra/select-option", "title": "DiscordSelectOption", "additionalProperties": false, type: "object", required: ["label", "value"], properties: { "label": { type: "string", "minLength": 1 }, "value": { type: "string", "minLength": 1 }, "description": { type: "string" } } } as const;

export const DiscordSelectSchema = { "$id": "organizing/discord/algebra/select", "title": "DiscordSelect", "additionalProperties": false, type: "object", required: ["customId", "options"], properties: { "customId": { type: "string", "minLength": 1 }, "placeholder": { type: "string" }, "options": { type: "array", items: DiscordSelectOptionSchema }, "minValues": { type: "integer", "minimum": 0 }, "maxValues": { type: "integer", "minimum": 1 } } } as const;

export const DiscordAllowedMentionsSchema = { "$id": "organizing/discord/algebra/allowed-mentions", "title": "DiscordAllowedMentions", "additionalProperties": false, type: "object", properties: { "everyone": { type: "boolean" }, "roles": { type: "array", items: { type: "string" } }, "users": { type: "array", items: { type: "string" } } } } as const;

export const DiscordMessageSpecSchema = { "$id": "organizing/discord/algebra/message-spec", "title": "DiscordMessageSpec", "additionalProperties": false, type: "object", properties: { "content": { type: "string" }, "embeds": { type: "array", items: DiscordEmbedSchema }, "buttons": { type: "array", items: DiscordButtonSchema }, "selects": { type: "array", items: DiscordSelectSchema }, "allowedMentions": DiscordAllowedMentionsSchema, "ephemeral": { type: "boolean" } } } as const;

export const DiscordGuildSchema = { "$id": "organizing/discord/algebra/guild", "title": "DiscordGuild", "additionalProperties": false, type: "object", required: ["id", "name", "approximateMemberCount"], properties: { "id": { type: "string", "minLength": 1 }, "name": { type: "string" }, "approximateMemberCount": { anyOf: [{ type: "integer", "minimum": 0 }, { type: "null" }] } } } as const;

export const DiscordPermissionOverwriteSchema = { "$id": "organizing/discord/algebra/permission-overwrite", "title": "DiscordPermissionOverwrite", "additionalProperties": false, type: "object", required: ["id", "type", "allow", "deny"], properties: { "id": { type: "string", "minLength": 1 }, "type": { anyOf: [{ const: "role" }, { const: "member" }] }, "allow": { type: "string" }, "deny": { type: "string" } } } as const;

export const DiscordChannelSchema = { "$id": "organizing/discord/algebra/channel", "title": "DiscordChannel", "additionalProperties": false, type: "object", required: ["id", "name", "type", "parentId", "topic"], properties: { "id": { type: "string", "minLength": 1 }, "name": { type: "string" }, "type": { type: "integer", "minimum": 0 }, "parentId": { anyOf: [{ type: "string" }, { type: "null" }] }, "topic": { anyOf: [{ type: "string" }, { type: "null" }] }, "permissionOverwrites": { type: "array", items: DiscordPermissionOverwriteSchema } } } as const;

export const DiscordRoleSchema = { "$id": "organizing/discord/algebra/role", "title": "DiscordRole", "additionalProperties": false, type: "object", required: ["id", "name", "color", "permissions", "mentionable"], properties: { "id": { type: "string", "minLength": 1 }, "name": { type: "string" }, "color": { type: "integer", "minimum": 0 }, "permissions": { type: "string" }, "mentionable": { type: "boolean" } } } as const;

export const DiscordMessageSchema = { "$id": "organizing/discord/algebra/message", "title": "DiscordMessage", "additionalProperties": false, type: "object", required: ["id", "channelId", "authorId", "authorName", "authorBot", "content"], properties: { "id": { type: "string", "minLength": 1 }, "channelId": { type: "string", "minLength": 1 }, "authorId": { type: "string" }, "authorName": { type: "string" }, "authorBot": { type: "boolean" }, "content": { type: "string" } } } as const;

export const DiscordPersonaSchema = { "$id": "organizing/discord/algebra/persona", "title": "DiscordPersona", "additionalProperties": false, type: "object", required: ["id", "channelId", "name", "token"], properties: { "id": { type: "string", "minLength": 1 }, "channelId": { type: "string", "minLength": 1 }, "name": { type: "string" }, "token": { anyOf: [{ type: "string" }, { type: "null" }] } } } as const;

export const DiscordOperationSchema = { "$id": "organizing/discord/algebra/operation", "title": "DiscordOperation", "additionalProperties": false, type: "object", required: ["name", "capability", "readOnly", "tool"], properties: { "name": { type: "string", "minLength": 1 }, "capability": CapabilitySchema, "readOnly": { type: "boolean" }, "tool": ToolDefinitionSchema } } as const;

export const DiscordDispatchIntentSchema = { "$id": "organizing/discord/algebra/dispatch-intent", "title": "DiscordDispatchIntent", "additionalProperties": false, type: "object", required: ["agentId", "guildId", "call"], properties: { "agentId": { type: "string", "minLength": 1 }, "guildId": { type: "string", "minLength": 1 }, "call": ToolCallSchema } } as const;

export type DiscordGuild = FromSchema<typeof DiscordGuildSchema>;
export type DiscordPermissionOverwrite = FromSchema<typeof DiscordPermissionOverwriteSchema>;
export type DiscordChannel = FromSchema<typeof DiscordChannelSchema>;
export type DiscordRole = FromSchema<typeof DiscordRoleSchema>;
export type DiscordMessage = FromSchema<typeof DiscordMessageSchema>;
export type DiscordPersona = FromSchema<typeof DiscordPersonaSchema>;
export type DiscordOperation = FromSchema<typeof DiscordOperationSchema>;
export type DiscordDispatchIntent = FromSchema<typeof DiscordDispatchIntentSchema>;
export type DiscordCapabilityGrant = FromSchema<typeof DiscordCapabilityGrantSchema>;
export type DiscordEmbedField = FromSchema<typeof DiscordEmbedFieldSchema>;
export type DiscordEmbed = FromSchema<typeof DiscordEmbedSchema>;
export type DiscordButton = FromSchema<typeof DiscordButtonSchema>;
export type DiscordSelectOption = FromSchema<typeof DiscordSelectOptionSchema>;
export type DiscordSelect = FromSchema<typeof DiscordSelectSchema>;
export type DiscordAllowedMentions = FromSchema<typeof DiscordAllowedMentionsSchema>;
export type DiscordMessageSpec = FromSchema<typeof DiscordMessageSpecSchema>;

export const discordCapabilityGrantCarrier = carrierFrom(DiscordCapabilityGrantSchema);

export const discordEmbedCarrier = carrierFrom(DiscordEmbedSchema);

export const discordButtonCarrier = carrierFrom(DiscordButtonSchema);

export const discordSelectCarrier = carrierFrom(DiscordSelectSchema);

export const discordMessageSpecCarrier = carrierFrom(DiscordMessageSpecSchema);

export const discordGuildCarrier = carrierFrom(DiscordGuildSchema);

export const discordChannelCarrier = carrierFrom(DiscordChannelSchema);

export const discordPermissionOverwriteCarrier = carrierFrom(DiscordPermissionOverwriteSchema);

export const discordRoleCarrier = carrierFrom(DiscordRoleSchema);

export const discordMessageCarrier = carrierFrom(DiscordMessageSchema);

export const discordPersonaCarrier = carrierFrom(DiscordPersonaSchema);

export const discordOperationCarrier = carrierFrom(DiscordOperationSchema);

export const discordDispatchIntentCarrier = carrierFrom(DiscordDispatchIntentSchema);

export const canonicalizeDiscordGuildAction = action({
  verb: "organizing.discord.canonicalize-guild",
  summary: "Canonicalize an admitted Discord guild carrier through the relational IR.",
  description: "Domain and codomain: a DiscordGuild carrier. Body: the CHL identity term.",
  domain: discordGuildCarrier,
  codomain: discordGuildCarrier,
  runTerm: tm.lam(tm.var(0)),
});

export const canonicalizeDiscordCapabilityGrantAction = action({
  verb: "organizing.discord.canonicalize-capability-grant",
  summary: "Canonicalize an admitted Discord capability grant through the relational IR.",
  description: "Domain and codomain: a DiscordCapabilityGrant carrier. Body: the CHL identity term.",
  domain: discordCapabilityGrantCarrier,
  codomain: discordCapabilityGrantCarrier,
  runTerm: tm.lam(tm.var(0)),
});

export const canonicalizeDiscordEmbedAction = action({
  verb: "organizing.discord.canonicalize-embed",
  summary: "Canonicalize an admitted Discord embed carrier through the relational IR.",
  description: "Domain and codomain: a DiscordEmbed carrier. Body: the CHL identity term.",
  domain: discordEmbedCarrier,
  codomain: discordEmbedCarrier,
  runTerm: tm.lam(tm.var(0)),
});

export const canonicalizeDiscordButtonAction = action({
  verb: "organizing.discord.canonicalize-button",
  summary: "Canonicalize an admitted Discord button carrier through the relational IR.",
  description: "Domain and codomain: a DiscordButton carrier. Body: the CHL identity term.",
  domain: discordButtonCarrier,
  codomain: discordButtonCarrier,
  runTerm: tm.lam(tm.var(0)),
});

export const canonicalizeDiscordSelectAction = action({
  verb: "organizing.discord.canonicalize-select",
  summary: "Canonicalize an admitted Discord select-menu carrier through the relational IR.",
  description: "Domain and codomain: a DiscordSelect carrier. Body: the CHL identity term.",
  domain: discordSelectCarrier,
  codomain: discordSelectCarrier,
  runTerm: tm.lam(tm.var(0)),
});

export const canonicalizeDiscordMessageSpecAction = action({
  verb: "organizing.discord.canonicalize-message-spec",
  summary: "Canonicalize an admitted Discord message-spec carrier through the relational IR.",
  description: "Domain and codomain: a DiscordMessageSpec carrier. Body: the CHL identity term.",
  domain: discordMessageSpecCarrier,
  codomain: discordMessageSpecCarrier,
  runTerm: tm.lam(tm.var(0)),
});

export const canonicalizeDiscordChannelAction = action({
  verb: "organizing.discord.canonicalize-channel",
  summary: "Canonicalize an admitted Discord channel carrier through the relational IR.",
  description: "Domain and codomain: a DiscordChannel carrier. Body: the CHL identity term.",
  domain: discordChannelCarrier,
  codomain: discordChannelCarrier,
  runTerm: tm.lam(tm.var(0)),
});

export const canonicalizeDiscordPermissionOverwriteAction = action({
  verb: "organizing.discord.canonicalize-permission-overwrite",
  summary: "Canonicalize an admitted Discord channel permission overwrite carrier through the relational IR.",
  description: "Domain and codomain: a DiscordPermissionOverwrite carrier. Body: the CHL identity term.",
  domain: discordPermissionOverwriteCarrier,
  codomain: discordPermissionOverwriteCarrier,
  runTerm: tm.lam(tm.var(0)),
});

export const canonicalizeDiscordRoleAction = action({
  verb: "organizing.discord.canonicalize-role",
  summary: "Canonicalize an admitted Discord role carrier through the relational IR.",
  description: "Domain and codomain: a DiscordRole carrier. Body: the CHL identity term.",
  domain: discordRoleCarrier,
  codomain: discordRoleCarrier,
  runTerm: tm.lam(tm.var(0)),
});

export const canonicalizeDiscordMessageAction = action({
  verb: "organizing.discord.canonicalize-message",
  summary: "Canonicalize an admitted Discord message carrier through the relational IR.",
  description: "Domain and codomain: a DiscordMessage carrier. Body: the CHL identity term.",
  domain: discordMessageCarrier,
  codomain: discordMessageCarrier,
  runTerm: tm.lam(tm.var(0)),
});

export const canonicalizeDiscordPersonaAction = action({
  verb: "organizing.discord.canonicalize-persona",
  summary: "Canonicalize an admitted Discord persona carrier through the relational IR.",
  description: "Domain and codomain: a DiscordPersona carrier. Body: the CHL identity term.",
  domain: discordPersonaCarrier,
  codomain: discordPersonaCarrier,
  runTerm: tm.lam(tm.var(0)),
});

export const canonicalizeDiscordOperationAction = action({
  verb: "organizing.discord.canonicalize-operation",
  summary: "Canonicalize an admitted Discord operation carrier through the relational IR.",
  description: "Domain and codomain: a DiscordOperation carrier. Body: the CHL identity term.",
  domain: discordOperationCarrier,
  codomain: discordOperationCarrier,
  runTerm: tm.lam(tm.var(0)),
});

export const canonicalizeDiscordDispatchIntentAction = action({
  verb: "organizing.discord.canonicalize-dispatch-intent",
  summary: "Canonicalize an admitted Discord dispatch intent carrier through the relational IR.",
  description: "Domain and codomain: a DiscordDispatchIntent carrier. Body: the CHL identity term.",
  domain: discordDispatchIntentCarrier,
  codomain: discordDispatchIntentCarrier,
  runTerm: tm.lam(tm.var(0)),
});

export const actions = Object.freeze([
  canonicalizeDiscordCapabilityGrantAction,
  canonicalizeDiscordEmbedAction,
  canonicalizeDiscordButtonAction,
  canonicalizeDiscordSelectAction,
  canonicalizeDiscordMessageSpecAction,
  canonicalizeDiscordGuildAction,
  canonicalizeDiscordChannelAction,
  canonicalizeDiscordPermissionOverwriteAction,
  canonicalizeDiscordRoleAction,
  canonicalizeDiscordMessageAction,
  canonicalizeDiscordPersonaAction,
  canonicalizeDiscordOperationAction,
  canonicalizeDiscordDispatchIntentAction,
]);

export function discordCapabilityGrant(input: DiscordCapabilityGrant): DiscordCapabilityGrant {
  return discordCapabilityGrantCarrier.assert(input, "discord capability grant") as DiscordCapabilityGrant;
}

export function discordEmbed(input: DiscordEmbed): DiscordEmbed {
  return discordEmbedCarrier.assert(input, "discord embed") as DiscordEmbed;
}

export function discordButton(input: DiscordButton): DiscordButton {
  return discordButtonCarrier.assert(input, "discord button") as DiscordButton;
}

export function discordSelect(input: DiscordSelect): DiscordSelect {
  return discordSelectCarrier.assert(input, "discord select") as DiscordSelect;
}

export function discordMessageSpec(input: DiscordMessageSpec): DiscordMessageSpec {
  return discordMessageSpecCarrier.assert(input, "discord message spec") as DiscordMessageSpec;
}

export function discordGuild(input: DiscordGuild): DiscordGuild {
  return discordGuildCarrier.assert(input, "discord guild") as DiscordGuild;
}

export function discordChannel(input: DiscordChannel): DiscordChannel {
  return discordChannelCarrier.assert(input, "discord channel") as DiscordChannel;
}

export function discordPermissionOverwrite(input: DiscordPermissionOverwrite): DiscordPermissionOverwrite {
  return discordPermissionOverwriteCarrier.assert(input, "discord permission overwrite") as DiscordPermissionOverwrite;
}

export function discordRole(input: DiscordRole): DiscordRole {
  return discordRoleCarrier.assert(input, "discord role") as DiscordRole;
}

export function discordMessage(input: DiscordMessage): DiscordMessage {
  return discordMessageCarrier.assert(input, "discord message") as DiscordMessage;
}

export function discordPersona(input: DiscordPersona): DiscordPersona {
  return discordPersonaCarrier.assert(input, "discord persona") as DiscordPersona;
}

export function discordOperation(input: DiscordOperation): DiscordOperation {
  return discordOperationCarrier.assert(input, "discord operation") as DiscordOperation;
}

export function discordDispatchIntent(input: DiscordDispatchIntent): DiscordDispatchIntent {
  return discordDispatchIntentCarrier.assert(input, "discord dispatch intent") as DiscordDispatchIntent;
}

export function discordGuildTerm(input: DiscordGuild): Tm {
  return carrierToTerm(requireJsonValue(discordGuild(input), "discord guild"));
}

export function discordCapabilityGrantTerm(input: DiscordCapabilityGrant): Tm {
  return carrierToTerm(requireJsonValue(discordCapabilityGrant(input), "discord capability grant"));
}

export function discordEmbedTerm(input: DiscordEmbed): Tm {
  return carrierToTerm(requireJsonValue(discordEmbed(input), "discord embed"));
}

export function discordButtonTerm(input: DiscordButton): Tm {
  return carrierToTerm(requireJsonValue(discordButton(input), "discord button"));
}

export function discordSelectTerm(input: DiscordSelect): Tm {
  return carrierToTerm(requireJsonValue(discordSelect(input), "discord select"));
}

export function discordMessageSpecTerm(input: DiscordMessageSpec): Tm {
  return carrierToTerm(requireJsonValue(discordMessageSpec(input), "discord message spec"));
}

export function discordChannelTerm(input: DiscordChannel): Tm {
  return carrierToTerm(requireJsonValue(discordChannel(input), "discord channel"));
}

export function discordRoleTerm(input: DiscordRole): Tm {
  return carrierToTerm(requireJsonValue(discordRole(input), "discord role"));
}

export function discordMessageTerm(input: DiscordMessage): Tm {
  return carrierToTerm(requireJsonValue(discordMessage(input), "discord message"));
}

export function discordPersonaTerm(input: DiscordPersona): Tm {
  return carrierToTerm(requireJsonValue(discordPersona(input), "discord persona"));
}

export function discordOperationTerm(input: DiscordOperation): Tm {
  return carrierToTerm(requireJsonValue(discordOperation(input), "discord operation"));
}

export function discordDispatchIntentTerm(input: DiscordDispatchIntent): Tm {
  return carrierToTerm(requireJsonValue(discordDispatchIntent(input), "discord dispatch intent"));
}
