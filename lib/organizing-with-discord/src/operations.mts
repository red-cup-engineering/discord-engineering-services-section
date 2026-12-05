/**
 * operations - the Discord operation vocabulary, pure.
 *
 * Each operation an agent may perform on a guild is named once here as a
 * ToolDefinition together with the capability it requires. The agent is handed
 * exactly the tools its granted permissions allow, and ./dispatch executes them
 * against a DiscordTransport. No IO lives here.
 */
import type { JsonObject, ToolDefinition } from "@emsenn/organizing-with-agents/algebra";
import { toolDefinition } from "@emsenn/organizing-with-agents/algebra";

import { CAPABILITIES, discordCapabilityGrant, discordOperation, type Capability, type DiscordOperation } from "./algebra/index.mjs";

export type { Capability } from "./algebra/index.mjs";

/** The full set of capabilities - the maximum grant, full autonomy. */
export const ALL_CAPABILITIES: readonly Capability[] = CAPABILITIES;

/** A named operation: its tool definition and the capability it needs. */
export type Operation = DiscordOperation;
const str = (description: string): JsonObject => ({ type: "string", description });
const optStr = (description: string): JsonObject => ({ type: "string", description });

/** Schema for the optional rich embed on send_message. */
const EMBED_SCHEMA: JsonObject = { "description": "an optional rich embed (a titled card)", "additionalProperties": false, type: "object", properties: { "title": { type: "string" }, "description": { type: "string" }, "color": { type: "number", "description": "integer color, e.g. 5793266" }, "fields": { type: "array", items: { "additionalProperties": false, type: "object", required: ["name", "value"], properties: { "name": { type: "string" }, "value": { type: "string" } } } }, "footer": { type: "string" } } } as const;

/** Schema for the optional interactive buttons on send_message. */
const BUTTONS_SCHEMA: JsonObject = { type: "array", items: { "additionalProperties": false, type: "object", required: ["label", "custom_id"], properties: { "label": { type: "string" }, "custom_id": { type: "string", "description": "the id echoed back when the button is clicked" }, "style": { type: "number", "description": "1 primary, 2 secondary, 3 success, 4 danger" } } }, "description": "up to 5 interactive buttons; each fires an interaction with its custom_id when clicked" } as const;

/** Schema for optional string select menus on send_message. */
const SELECTS_SCHEMA: JsonObject = { type: "array", items: { "additionalProperties": false, type: "object", required: ["custom_id", "options"], properties: { "custom_id": { type: "string", "description": "the id echoed back when the select menu is used" }, "placeholder": { type: "string" }, "min_values": { type: "number", "description": "minimum selected values" }, "max_values": { type: "number", "description": "maximum selected values" }, "options": { type: "array", items: { "additionalProperties": false, type: "object", required: ["label", "value"], properties: { "label": { type: "string" }, "value": { type: "string" }, "description": { type: "string" } } } } } }, "description": "string select menus; each fires an interaction with its custom_id and selected value(s)" } as const;

function op(
  name: string,
  capability: Capability,
  readOnly: boolean,
  description: string,
  properties: JsonObject,
  required: readonly string[],
): Operation {
  return Object.freeze(discordOperation({
    name,
    capability,
    readOnly,
    tool: toolDefinition({
      name,
      description,
      parameters: { type: "object", properties, required: [...required] },
    }),
  }));
}

/**
 * Every operation, in catalog order. `done` is always available — it is how the
 * agent yields control when the server's goal for this cycle is met.
 */
export const OPERATIONS: readonly Operation[] = Object.freeze([
  op("list_channels", "read", true,
    "List every channel in the server with its id, name, and type.",
    {}, []),
  op("read_messages", "read", true,
    "Read the most recent messages in a channel (newest first).",
    { channel_id: str("the channel to read"), limit: { type: "number", description: "how many messages (1–100, default 50)" } },
    ["channel_id"]),
  op("list_roles", "read", true,
    "List every role in the server with its id and name.",
    {}, []),
  op("list_personas", "read", true,
    "List the webhook personas (bots) that exist in a channel.",
    { channel_id: str("the channel to list personas in") },
    ["channel_id"]),

  op("send_message", "message", false,
    "Post a message to a channel as the operating bot. Provide plain text and/or a rich embed, and optionally interactive buttons or select menus. By default @everyone/@here are not pinged.",
    { channel_id: str("the channel to post in"), content: optStr("the message text"), embed: EMBED_SCHEMA, buttons: BUTTONS_SCHEMA, selects: SELECTS_SCHEMA },
    ["channel_id"]),
  op("send_dm", "message", false,
    "Send a private direct message to a user.",
    { user_id: str("the user to DM"), content: str("the message text") },
    ["user_id", "content"]),
  op("add_reaction", "message", false,
    "React to a message with a unicode emoji.",
    { channel_id: str("the channel"), message_id: str("the message to react to"), emoji: str("a unicode emoji, e.g. 👍") },
    ["channel_id", "message_id", "emoji"]),
  op("respond_interaction", "message", false,
    "Reply to an interaction (a slash command, button click, or menu choice). Use the interaction_id and interaction_token given to you in the event. Set ephemeral true to make the reply visible only to the invoking user.",
    { interaction_id: str("the interaction id from the event"), interaction_token: str("the interaction token from the event"), content: str("the reply text"), ephemeral: { type: "boolean", description: "reply only to the invoking user" } },
    ["interaction_id", "interaction_token", "content"]),

  op("edit_message", "manage-messages", false,
    "Edit a message the bot previously sent.",
    { channel_id: str("the channel"), message_id: str("the message to edit"), content: str("the new text") },
    ["channel_id", "message_id", "content"]),
  op("delete_message", "manage-messages", false,
    "Delete a message.",
    { channel_id: str("the channel"), message_id: str("the message to delete") },
    ["channel_id", "message_id"]),
  op("bulk_delete", "manage-messages", false,
    "Delete many messages from a channel at once (a moderation purge).",
    { channel_id: str("the channel"), message_ids: { type: "array", description: "ids of messages to delete", items: { type: "string" } } },
    ["channel_id", "message_ids"]),
  op("pin_message", "manage-messages", false,
    "Pin a message to the channel.",
    { channel_id: str("the channel"), message_id: str("the message to pin") },
    ["channel_id", "message_id"]),
  op("unpin_message", "manage-messages", false,
    "Unpin a message.",
    { channel_id: str("the channel"), message_id: str("the message to unpin") },
    ["channel_id", "message_id"]),

  op("create_channel", "manage-channels", false,
    "Create a new channel. type: 0 text, 2 voice, 4 category, 15 forum.",
    { name: str("the channel name"), type: { type: "number", description: "channel type id (default 0=text)" }, topic: optStr("optional channel topic"), parent_id: optStr("optional parent category id") },
    ["name"]),
  op("modify_channel", "manage-channels", false,
    "Rename a channel or change its topic.",
    { channel_id: str("the channel to modify"), name: optStr("new name"), topic: optStr("new topic") },
    ["channel_id"]),
  op("delete_channel", "manage-channels", false,
    "Delete a channel.",
    { channel_id: str("the channel to delete") },
    ["channel_id"]),
  op("create_thread", "manage-channels", false,
    "Start a public thread in a channel.",
    { channel_id: str("the parent channel"), name: str("the thread name") },
    ["channel_id", "name"]),

  op("create_role", "manage-roles", false,
    "Create a new role.",
    { name: str("the role name"), mentionable: { type: "boolean", description: "whether the role can be @mentioned" } },
    ["name"]),
  op("delete_role", "manage-roles", false,
    "Delete a role.",
    { role_id: str("the role to delete") },
    ["role_id"]),
  op("assign_role", "manage-roles", false,
    "Give a member a role.",
    { user_id: str("the member's user id"), role_id: str("the role to assign") },
    ["user_id", "role_id"]),
  op("remove_role", "manage-roles", false,
    "Take a role from a member.",
    { user_id: str("the member's user id"), role_id: str("the role to remove") },
    ["user_id", "role_id"]),

  op("create_persona", "manage-personas", false,
    "Create a new webhook persona — effectively a new bot in a channel, with its own name. Use this to give a distinct voice or character its own identity.",
    { channel_id: str("the channel the persona lives in"), name: str("the persona's display name") },
    ["channel_id", "name"]),
  op("post_as_persona", "manage-personas", false,
    "Post a message AS a persona you created (using its name), not as the operating bot.",
    { persona_id: str("the persona id returned by create_persona"), content: str("the message text") },
    ["persona_id", "content"]),
  op("delete_persona", "manage-personas", false,
    "Delete a persona (bot).",
    { persona_id: str("the persona to delete") },
    ["persona_id"]),

  op("kick_member", "moderate", false,
    "Remove a member from the server (they can rejoin with a new invite).",
    { user_id: str("the member to kick"), reason: optStr("optional reason") },
    ["user_id"]),
  op("ban_member", "moderate", false,
    "Ban a member from the server.",
    { user_id: str("the member to ban"), delete_message_seconds: { type: "number", description: "delete this member's recent messages, in seconds (0–604800)" }, reason: optStr("optional reason") },
    ["user_id"]),
  op("timeout_member", "moderate", false,
    "Time a member out (mute) for a number of minutes; pass 0 to clear the timeout.",
    { user_id: str("the member to time out"), minutes: { type: "number", description: "duration in minutes (0 clears the timeout)" } },
    ["user_id", "minutes"]),

  op("list_commands", "read", true,
    "List the slash commands registered in the server.",
    {}, []),
  op("register_command", "manage-commands", false,
    "Register a new slash command in the server. After this, members can invoke /<name>, and you will receive an interaction event to respond to.",
    { name: str("the command name (lowercase, no spaces)"), description: str("what the command does") },
    ["name", "description"]),
  op("delete_command", "manage-commands", false,
    "Remove a slash command.",
    { command_id: str("the command to delete") },
    ["command_id"]),

  op("list_membership_plans", "manage-memberships", true,
    "List the paid membership plans the server can sell, including the Discord role and vault/member lanes each plan unlocks.",
    {}, []),
  op("create_membership_checkout", "manage-memberships", false,
    "Create checkout instructions for a Discord user to buy a membership plan. Use this when a member asks how to join, subscribe, pay, or unlock the vault.",
    { user_id: str("the Discord user id to create checkout for"), plan_id: str("the membership plan id"), provider: optStr("optional provider: stripe-checkout, stripe-stablecoin, hive-transfer, or mock") },
    ["user_id", "plan_id"]),

  op("measure_server", "measure", true,
    "Measure this server's political economy: its capital across the sixteen forms (capital.md §2), the §13 evaluation framework, how much of its value is platform-trapped versus community-durable, and what knowledge is buried in chat. Use this to understand who produces value and who captures it before acting.",
    {}, []),
  op("rescue_knowledge", "measure", false,
    "Convert platform-trapped capital into durable capital: rescue buried knowledge (pinned rules, FAQs, decisions, onboarding, protocols, histories) out of Discord's weak archive into durable, exportable files the community owns. Additive — the Discord original is untouched.",
    { channel_id: optStr("optional: only rescue from this channel") },
    []),
  op("surface_economy", "message", false,
    "Post a plain, legible summary of the server's political economy to a channel so members can see who produces value and who captures it, and how trapped vs. durable the server's capital is.",
    { channel_id: str("the channel to post the summary in") },
    ["channel_id"]),
  op("recommend_to_moderators", "read", false,
    "Surface a recommendation for the HUMAN moderators on a matter capital.md §12 reserves for people — conflict mediation, a ban or its appeal, crisis prioritization, or governance. Use this instead of acting on such matters yourself.",
    { matter: str("what the moderators should consider"), reason: str("why, and what you observed") },
    ["matter", "reason"]),

  op("done", "read", true,
    "Yield control: the server's goal for this cycle is met. Give a one-line summary of what you did.",
    { summary: str("a one-line summary of the actions taken") },
    ["summary"]),
]);

/** Operations keyed by tool name. */
export const OPERATION_BY_NAME: ReadonlyMap<string, Operation> = new Map(
  OPERATIONS.map((operation) => [operation.name, operation]),
);

/** The tool name an agent calls to yield. */
export const DONE_TOOL = "done";

/**
 * The tool definitions an agent should be offered given a set of granted
 * capabilities. `done` is always included. Pass ALL_CAPABILITIES for full
 * autonomy, or a subset to scope what the agent is permitted to do.
 */
export function toolsFor(capabilities: readonly Capability[]): readonly ToolDefinition[] {
  const granted = new Set<Capability>(discordCapabilityGrant({ capabilities: [...capabilities] }).capabilities);
  return Object.freeze(
    OPERATIONS.filter((o) => o.name === DONE_TOOL || granted.has(o.capability)).map((o) => o.tool),
  );
}

/** Every tool definition (full autonomy). */
export const DISCORD_TOOLS: readonly ToolDefinition[] = toolsFor(ALL_CAPABILITIES);
