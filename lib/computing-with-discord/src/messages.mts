/**
 * messages — rich message, embed, component, interaction, and application-command
 * carriers, and their Discord wire encoders. Pure: types and total functions, no
 * IO. ./transport consumes these to send embeds and interactive components, to
 * respond to interactions, and to register slash commands — the surface that
 * brings the package to parity with production bot frameworks (discord.js et al.).
 */
import type { JsonObject, JsonValue } from "@emsenn/organizing-with-agents/algebra";

// ── embeds ────────────────────────────────────────────────────────────────────
/** A field in a rich embed. */
export type EmbedField = Readonly<{ name: string; value: string; inline?: boolean }>;

/** A rich embed: the card-style message body bots use for structured content. */
export type EmbedSpec = Readonly<{
  title?: string;
  description?: string;
  /** Integer color, e.g. 0x5865f2. */
  color?: number;
  url?: string;
  fields?: readonly EmbedField[];
  footer?: string;
  imageUrl?: string;
  thumbnailUrl?: string;
}>;

// ── message components (buttons, select menus) ────────────────────────────────
/** A button. style: 1 primary, 2 secondary, 3 success, 4 danger, 5 link. */
export type ButtonSpec = Readonly<{
  label: string;
  /** custom id the INTERACTION_CREATE event echoes back; required unless `url`. */
  customId?: string;
  style?: number;
  /** a link button (style 5) opens this url instead of firing an interaction. */
  url?: string;
  emoji?: string;
  disabled?: boolean;
}>;

/** An option in a select menu. */
export type SelectOption = Readonly<{ label: string; value: string; description?: string }>;

/** A string select menu. */
export type SelectSpec = Readonly<{
  customId: string;
  placeholder?: string;
  options: readonly SelectOption[];
  minValues?: number;
  maxValues?: number;
}>;

/** Whose mentions a message is allowed to ping. Default suppresses @everyone/@here. */
export type AllowedMentions = Readonly<{
  everyone?: boolean;
  roles?: readonly string[];
  users?: readonly string[];
}>;

/** A full message body: text and/or embeds and/or interactive components. */
export type MessageSpec = Readonly<{
  content?: string;
  embeds?: readonly EmbedSpec[];
  buttons?: readonly ButtonSpec[];
  selects?: readonly SelectSpec[];
  allowedMentions?: AllowedMentions;
  /** make the reply only visible to the invoking user (interaction responses only). */
  ephemeral?: boolean;
}>;

/** Coerce a plain string or a spec into a MessageSpec. */
export function toMessageSpec(value: string | MessageSpec): MessageSpec {
  return typeof value === "string" ? { content: value } : value;
}

/** A short, human-readable digest of a spec, for logs and the in-memory model. */
export function digestMessage(spec: MessageSpec): string {
  const parts: string[] = [];
  if (spec.content !== undefined && spec.content.length > 0) parts.push(spec.content);
  for (const embed of spec.embeds ?? []) parts.push(`[embed${embed.title ? ` ${embed.title}` : ""}]`);
  if ((spec.buttons ?? []).length > 0) parts.push(`[${spec.buttons!.length} button(s)]`);
  if ((spec.selects ?? []).length > 0) parts.push(`[${spec.selects!.length} select(s)]`);
  return parts.join(" ");
}

// ── wire encoders ─────────────────────────────────────────────────────────────
function encodeEmbed(embed: EmbedSpec): JsonObject {
  return {
    ...(embed.title === undefined ? {} : { title: embed.title }),
    ...(embed.description === undefined ? {} : { description: embed.description }),
    ...(embed.color === undefined ? {} : { color: embed.color }),
    ...(embed.url === undefined ? {} : { url: embed.url }),
    ...(embed.footer === undefined ? {} : { footer: { text: embed.footer } }),
    ...(embed.imageUrl === undefined ? {} : { image: { url: embed.imageUrl } }),
    ...(embed.thumbnailUrl === undefined ? {} : { thumbnail: { url: embed.thumbnailUrl } }),
    ...(embed.fields === undefined ? {} : {
      fields: embed.fields.map((f) => ({ name: f.name, value: f.value, inline: f.inline ?? false })),
    }),
  };
}

function encodeButton(button: ButtonSpec): JsonObject {
  const style = button.url !== undefined ? 5 : (button.style ?? 1);
  return {
    type: 2,
    style,
    label: button.label,
    disabled: button.disabled ?? false,
    ...(button.emoji === undefined ? {} : { emoji: { name: button.emoji } }),
    ...(button.url !== undefined ? { url: button.url } : { custom_id: button.customId ?? button.label }),
  };
}

function encodeSelect(select: SelectSpec): JsonObject {
  return {
    type: 1, // action row wrapping the select
    components: [{
      type: 3,
      custom_id: select.customId,
      ...(select.placeholder === undefined ? {} : { placeholder: select.placeholder }),
      ...(select.minValues === undefined ? {} : { min_values: select.minValues }),
      ...(select.maxValues === undefined ? {} : { max_values: select.maxValues }),
      options: select.options.map((o) => ({
        label: o.label, value: o.value,
        ...(o.description === undefined ? {} : { description: o.description }),
      })),
    }],
  };
}

function encodeAllowedMentions(allowed: AllowedMentions | undefined): JsonObject {
  // Default-deny @everyone/@here; parse only what is explicitly granted.
  const parse: string[] = [];
  if (allowed?.everyone === true) parse.push("everyone");
  return {
    parse,
    ...(allowed?.roles === undefined ? {} : { roles: [...allowed.roles] }),
    ...(allowed?.users === undefined ? {} : { users: [...allowed.users] }),
  };
}

/** Encode the components array (one action row of buttons + a row per select). */
export function encodeComponents(spec: MessageSpec): readonly JsonValue[] {
  const rows: JsonValue[] = [];
  const buttons = spec.buttons ?? [];
  if (buttons.length > 0) {
    rows.push({ type: 1, components: buttons.slice(0, 5).map(encodeButton) });
  }
  for (const select of spec.selects ?? []) rows.push(encodeSelect(select));
  return rows;
}

/** Encode a MessageSpec into a Discord message-create/edit body. */
export function encodeMessageBody(spec: MessageSpec): JsonObject {
  const components = encodeComponents(spec);
  return {
    ...(spec.content === undefined ? {} : { content: spec.content }),
    ...(spec.embeds === undefined ? {} : { embeds: spec.embeds.map(encodeEmbed) }),
    ...(components.length === 0 ? {} : { components }),
    allowed_mentions: encodeAllowedMentions(spec.allowedMentions),
  };
}

// ── interactions ──────────────────────────────────────────────────────────────
/** A response to an interaction (slash command, button, or select). */
export type InteractionResponse = Readonly<{
  /** 4 = reply (default), 5 = defer, 6 = deferred update, 7 = update the message. */
  type?: number;
  message?: MessageSpec;
}>;

/** Encode an interaction callback body. */
export function encodeInteractionResponse(response: InteractionResponse): JsonObject {
  const type = response.type ?? 4;
  if (response.message === undefined) return { type };
  const body = encodeMessageBody(response.message);
  if (response.message.ephemeral === true) {
    // flag 64 = EPHEMERAL
    return { type, data: { ...body, flags: 64 } };
  }
  return { type, data: body };
}

// ── application (slash) commands ──────────────────────────────────────────────
/** A slash-command option. type: 3 string, 4 integer, 5 boolean, 6 user, 7 channel. */
export type CommandOption = Readonly<{
  name: string;
  description: string;
  type?: number;
  required?: boolean;
}>;

/** A slash command (CHAT_INPUT). */
export type CommandSpec = Readonly<{
  name: string;
  description: string;
  options?: readonly CommandOption[];
}>;

/** A registered command as the agent reasons over it. */
export type Command = Readonly<{ id: string; name: string; description: string }>;

/** Encode a slash command for registration. */
export function encodeCommand(command: CommandSpec): JsonObject {
  return {
    name: command.name,
    description: command.description,
    type: 1, // CHAT_INPUT
    ...(command.options === undefined ? {} : {
      options: command.options.map((o) => ({
        name: o.name, description: o.description, type: o.type ?? 3, required: o.required ?? false,
      })),
    }),
  };
}
