/**
 * transport — the thin Discord REST binding.
 *
 * This is one of the two side-effecting boundaries of the package (the other is
 * ./gateway). Per the corpus doctrine, all domain logic lives in pure modules
 * (./operations, ./dispatch, ./topology); this layer only resolves the bot token
 * (via ./holography) and turns capability calls into Discord REST requests.
 *
 * The DiscordTransport interface is the capability surface the agentic loop runs
 * against. `discordRestTransport` binds it to the live Discord API; `inMemoryGuild`
 * binds it to an in-process guild model so the loop can be driven, tested, and
 * dry-run without a token or the network. Both satisfy the SAME interface, so the
 * agent cannot tell which it is operating — autonomy is the same code path.
 */
import { resolveBotToken, type HolographyOptions } from "./holography.mjs";
import {
  digestMessage,
  encodeCommand,
  encodeInteractionResponse,
  encodeMessageBody,
  toMessageSpec,
  type Command,
  type CommandSpec,
  type InteractionResponse,
  type MessageSpec,
} from "./messages.mjs";
import {
  discordChannel,
  discordGuild,
  discordMessage,
  discordPersona,
  discordRole,
  type DiscordChannel,
  type DiscordGuild,
  type DiscordMessage,
  type DiscordPersona,
  type DiscordPermissionOverwrite,
  type DiscordRole,
} from "./algebra/index.mjs";

const DISCORD_API_BASE = "https://discord.com/api/v10";

/** Discord channel type ids the agent works with. */
export const CHANNEL_TYPE = Object.freeze({
  dm: 1,
  text: 0,
  voice: 2,
  category: 4,
  announcement: 5,
  publicThread: 11,
  forum: 15,
}) as Readonly<Record<string, number>>;

// ── domain shapes (the subset the agent reasons over) ────────────────────────
export type Channel = DiscordChannel;

export type PermissionOverwrite = DiscordPermissionOverwrite;

export type Role = DiscordRole;

export type Message = DiscordMessage;

/** A webhook is the realistic "new bot": a uniquely named, uniquely avatared
 *  posting identity an agent can mint in a channel and post as. */
export type Persona = DiscordPersona;

export type Guild = DiscordGuild;

export type CurrentUser = Readonly<{ id: string; username: string; bot: boolean }>;

// ── capability surface ───────────────────────────────────────────────────────
/** What an agent may do to a guild. Both the live REST binding and the in-memory
 *  binding implement it; the loop depends only on this. */
export interface DiscordTransport {
  getGuild(guildId: string): Promise<Guild>;
  listChannels(guildId: string): Promise<readonly Channel[]>;
  createChannel(
    guildId: string,
    body: Readonly<{
      name: string;
      type?: number;
      parentId?: string;
      topic?: string;
      permissionOverwrites?: readonly PermissionOverwrite[];
    }>,
  ): Promise<Channel>;
  modifyChannel(
    channelId: string,
    body: Readonly<{
      name?: string;
      topic?: string;
      parentId?: string;
      permissionOverwrites?: readonly PermissionOverwrite[];
    }>,
  ): Promise<Channel>;
  deleteChannel(channelId: string): Promise<void>;

  listMessages(channelId: string, limit?: number): Promise<readonly Message[]>;
  /** The pinned messages of a channel — the server's weak archive (the
   *  "anti-archive"), the first place buried durable knowledge hides. */
  listPins(channelId: string): Promise<readonly Message[]>;
  /** Send a message. Accepts plain text or a full MessageSpec (embeds, buttons,
   *  select menus, mention controls). */
  createMessage(channelId: string, message: string | MessageSpec): Promise<Message>;
  editMessage(channelId: string, messageId: string, message: string | MessageSpec): Promise<Message>;
  deleteMessage(channelId: string, messageId: string): Promise<void>;
  /** Delete many messages in one call (the bulk-delete moderation primitive). */
  bulkDeleteMessages(channelId: string, messageIds: readonly string[]): Promise<void>;
  addReaction(channelId: string, messageId: string, emoji: string): Promise<void>;
  pinMessage(channelId: string, messageId: string): Promise<void>;
  unpinMessage(channelId: string, messageId: string): Promise<void>;

  listRoles(guildId: string): Promise<readonly Role[]>;
  createRole(
    guildId: string,
    body: Readonly<{ name: string; color?: number; permissions?: string; mentionable?: boolean }>,
  ): Promise<Role>;
  deleteRole(guildId: string, roleId: string): Promise<void>;
  assignRole(guildId: string, userId: string, roleId: string): Promise<void>;
  removeRole(guildId: string, userId: string, roleId: string): Promise<void>;

  /** Mint a webhook persona ("a new bot") in a channel. */
  createPersona(channelId: string, name: string): Promise<Persona>;
  listPersonas(channelId: string): Promise<readonly Persona[]>;
  /** Post a message AS a persona (its name and avatar, not the operating bot). */
  postAsPersona(persona: Persona, message: string | MessageSpec): Promise<void>;
  deletePersona(personaId: string): Promise<void>;

  createThread(
    channelId: string,
    body: Readonly<{ name: string; type?: number }>,
  ): Promise<Channel>;

  // ── moderation ──────────────────────────────────────────────────────────────
  kickMember(guildId: string, userId: string): Promise<void>;
  banMember(guildId: string, userId: string, deleteMessageSeconds?: number): Promise<void>;
  /** Time a member out (mute) until an ISO instant; pass null to clear. */
  timeoutMember(guildId: string, userId: string, untilIso: string | null): Promise<void>;

  // ── direct messages ──────────────────────────────────────────────────────────
  /** Open (or get) a DM channel with a user; returns the channel id to send to. */
  createDM(userId: string): Promise<string>;

  // ── application (slash) commands ──────────────────────────────────────────────
  /** The bot's application id (needed to register commands). */
  getApplicationId(): Promise<string>;
  /** The bot user bound to the token. */
  getCurrentUser(): Promise<CurrentUser>;
  listCommands(applicationId: string, guildId: string): Promise<readonly Command[]>;
  registerCommand(applicationId: string, guildId: string, command: CommandSpec): Promise<Command>;
  deleteCommand(applicationId: string, guildId: string, commandId: string): Promise<void>;

  // ── interactions (slash / button / select responses) ──────────────────────────
  respondToInteraction(
    interactionId: string,
    interactionToken: string,
    response: InteractionResponse,
  ): Promise<void>;

  // ── identity / resolution ─────────────────────────────────────────────────────
  /** The guilds this bot is a member of — used to resolve a server by NAME. */
  listMyGuilds(): Promise<readonly Guild[]>;
}

/** Resolve a guild the bot is in by (case-insensitive) name; null when not found
 *  or ambiguous-but-none-exact. The API speaks guild ids, not names — this is how
 *  a human-facing "server name" becomes an id. */
export async function resolveGuildByName(transport: DiscordTransport, name: string): Promise<Guild | null> {
  const guilds = await transport.listMyGuilds();
  const lower = name.trim().toLowerCase();
  const exact = guilds.filter((g) => g.name.toLowerCase() === lower);
  if (exact.length === 1) return exact[0]!;
  if (exact.length > 1) return null;
  const partial = guilds.filter((g) => g.name.toLowerCase().includes(lower));
  return partial.length === 1 ? partial[0]! : null;
}

// ── live REST binding ────────────────────────────────────────────────────────
/** Options for the live transport: the bot token source and an injectable fetch. */
export type RestOptions = HolographyOptions & {
  readonly fetch?: typeof fetch;
  readonly baseUrl?: string;
  /** Max 429 retries before giving up (default 3). */
  readonly maxRetries?: number;
};

/** Bind the DiscordTransport interface to the live Discord REST API. The bot
 *  token is resolved here and sent only as the Authorization header; it never
 *  enters a returned shape. Throws when no token is present. */
export function discordRestTransport(options: RestOptions = {}): DiscordTransport {
  const bearer = resolveBotToken(options);
  if (bearer === null) {
    throw new Error(
      "discord transport: no bot token present (set DISCORD_BOT_TOKEN or DISCORD_TOKEN)",
    );
  }
  const token = bearer.value;
  const doFetch = options.fetch ?? fetch;
  const base = options.baseUrl ?? DISCORD_API_BASE;
  const maxRetries = options.maxRetries ?? 3;

  async function request(method: string, path: string, body?: unknown): Promise<unknown> {
    const url = `${base}${path}`;
    for (let attempt = 0; ; attempt++) {
      const res = await doFetch(url, {
        method,
        headers: {
          authorization: `Bot ${token}`,
          "content-type": "application/json",
          "user-agent": "organizing-with-discord (https://561.group, 0.0.0)",
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
      if (res.status === 429 && attempt < maxRetries) {
        const retryAfter = await readRetryAfter(res);
        await sleep(retryAfter);
        continue;
      }
      if (res.status === 204) return null;
      const text = await res.text();
      if (!res.ok) throw new Error(`discord ${method} ${path} → ${res.status}: ${text.slice(0, 400)}`);
      return text.length === 0 ? null : (JSON.parse(text) as unknown);
    }
  }

  return {
    async getGuild(guildId) {
      return decodeGuild(await request("GET", `/guilds/${guildId}?with_counts=true`));
    },
    async listChannels(guildId) {
      return decodeArray(await request("GET", `/guilds/${guildId}/channels`), decodeChannel);
    },
    async createChannel(guildId, b) {
      return decodeChannel(await request("POST", `/guilds/${guildId}/channels`, {
        name: b.name,
        type: b.type ?? CHANNEL_TYPE["text"],
        ...(b.parentId === undefined ? {} : { parent_id: b.parentId }),
        ...(b.topic === undefined ? {} : { topic: b.topic }),
        ...(b.permissionOverwrites === undefined ? {} : { permission_overwrites: b.permissionOverwrites.map(encodePermissionOverwrite) }),
      }));
    },
    async modifyChannel(channelId, b) {
      return decodeChannel(await request("PATCH", `/channels/${channelId}`, {
        ...(b.name === undefined ? {} : { name: b.name }),
        ...(b.topic === undefined ? {} : { topic: b.topic }),
        ...(b.parentId === undefined ? {} : { parent_id: b.parentId }),
        ...(b.permissionOverwrites === undefined ? {} : { permission_overwrites: b.permissionOverwrites.map(encodePermissionOverwrite) }),
      }));
    },
    async deleteChannel(channelId) {
      await request("DELETE", `/channels/${channelId}`);
    },
    async listMessages(channelId, limit = 50) {
      return decodeArray(
        await request("GET", `/channels/${channelId}/messages?limit=${Math.min(100, Math.max(1, limit))}`),
        decodeMessage,
      );
    },
    async listPins(channelId) {
      return decodeArray(await request("GET", `/channels/${channelId}/pins`), decodeMessage);
    },
    async createMessage(channelId, message) {
      return decodeMessage(await request("POST", `/channels/${channelId}/messages`, encodeMessageBody(toMessageSpec(message))));
    },
    async editMessage(channelId, messageId, message) {
      return decodeMessage(await request("PATCH", `/channels/${channelId}/messages/${messageId}`, encodeMessageBody(toMessageSpec(message))));
    },
    async deleteMessage(channelId, messageId) {
      await request("DELETE", `/channels/${channelId}/messages/${messageId}`);
    },
    async bulkDeleteMessages(channelId, messageIds) {
      await request("POST", `/channels/${channelId}/messages/bulk-delete`, { messages: [...messageIds] });
    },
    async addReaction(channelId, messageId, emoji) {
      await request("PUT", `/channels/${channelId}/messages/${messageId}/reactions/${encodeURIComponent(emoji)}/@me`);
    },
    async pinMessage(channelId, messageId) {
      await request("PUT", `/channels/${channelId}/pins/${messageId}`);
    },
    async unpinMessage(channelId, messageId) {
      await request("DELETE", `/channels/${channelId}/pins/${messageId}`);
    },
    async listRoles(guildId) {
      return decodeArray(await request("GET", `/guilds/${guildId}/roles`), decodeRole);
    },
    async createRole(guildId, b) {
      return decodeRole(await request("POST", `/guilds/${guildId}/roles`, {
        name: b.name,
        ...(b.color === undefined ? {} : { color: b.color }),
        ...(b.permissions === undefined ? {} : { permissions: b.permissions }),
        mentionable: b.mentionable ?? false,
      }));
    },
    async deleteRole(guildId, roleId) {
      await request("DELETE", `/guilds/${guildId}/roles/${roleId}`);
    },
    async assignRole(guildId, userId, roleId) {
      await request("PUT", `/guilds/${guildId}/members/${userId}/roles/${roleId}`);
    },
    async removeRole(guildId, userId, roleId) {
      await request("DELETE", `/guilds/${guildId}/members/${userId}/roles/${roleId}`);
    },
    async createPersona(channelId, name) {
      return decodePersona(await request("POST", `/channels/${channelId}/webhooks`, { name }), channelId);
    },
    async listPersonas(channelId) {
      return decodeArray(await request("GET", `/channels/${channelId}/webhooks`), (raw) => decodePersona(raw, channelId));
    },
    async postAsPersona(persona, message) {
      if (persona.token === null) {
        throw new Error(`persona ${persona.id} has no token; re-create it to post as it`);
      }
      await request("POST", `/webhooks/${persona.id}/${persona.token}`, encodeMessageBody(toMessageSpec(message)));
    },
    async deletePersona(personaId) {
      await request("DELETE", `/webhooks/${personaId}`);
    },
    async createThread(channelId, b) {
      return decodeChannel(await request("POST", `/channels/${channelId}/threads`, {
        name: b.name,
        type: b.type ?? CHANNEL_TYPE["publicThread"],
      }));
    },
    async kickMember(guildId, userId) {
      await request("DELETE", `/guilds/${guildId}/members/${userId}`);
    },
    async banMember(guildId, userId, deleteMessageSeconds) {
      await request("PUT", `/guilds/${guildId}/bans/${userId}`, {
        ...(deleteMessageSeconds === undefined ? {} : { delete_message_seconds: deleteMessageSeconds }),
      });
    },
    async timeoutMember(guildId, userId, untilIso) {
      await request("PATCH", `/guilds/${guildId}/members/${userId}`, { communication_disabled_until: untilIso });
    },
    async createDM(userId) {
      const channel = decodeChannel(await request("POST", `/users/@me/channels`, { recipient_id: userId }));
      return channel.id;
    },
    async getApplicationId() {
      return str(obj(await request("GET", `/applications/@me`))["id"]);
    },
    async getCurrentUser() {
      return decodeCurrentUser(await request("GET", `/users/@me`));
    },
    async listCommands(applicationId, guildId) {
      return decodeArray(await request("GET", `/applications/${applicationId}/guilds/${guildId}/commands`), decodeCommand);
    },
    async registerCommand(applicationId, guildId, command) {
      return decodeCommand(await request("POST", `/applications/${applicationId}/guilds/${guildId}/commands`, encodeCommand(command)));
    },
    async deleteCommand(applicationId, guildId, commandId) {
      await request("DELETE", `/applications/${applicationId}/guilds/${guildId}/commands/${commandId}`);
    },
    async respondToInteraction(interactionId, interactionToken, response) {
      await request("POST", `/interactions/${interactionId}/${interactionToken}/callback`, encodeInteractionResponse(response));
    },
    async listMyGuilds() {
      return decodeArray(await request("GET", `/users/@me/guilds`), decodeGuild);
    },
  };
}

// ── wire decoders (tolerant; only the fields the agent uses) ──────────────────
function obj(raw: unknown): Record<string, unknown> {
  return raw !== null && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
}
function str(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value : fallback;
}
function num(value: unknown, fallback = 0): number {
  return typeof value === "number" ? value : fallback;
}
function decodeArray<T>(raw: unknown, decode: (item: unknown) => T): readonly T[] {
  return Array.isArray(raw) ? Object.freeze(raw.map(decode)) : Object.freeze([]);
}
function encodePermissionOverwrite(overwrite: PermissionOverwrite): Record<string, unknown> {
  return {
    id: overwrite.id,
    type: overwrite.type === "role" ? 0 : 1,
    allow: overwrite.allow,
    deny: overwrite.deny,
  };
}
function decodePermissionOverwrite(raw: unknown): PermissionOverwrite {
  const o = obj(raw);
  return {
    id: str(o["id"]),
    type: o["type"] === 1 ? "member" : "role",
    allow: str(o["allow"], "0"),
    deny: str(o["deny"], "0"),
  };
}
function decodeGuild(raw: unknown): Guild {
  const o = obj(raw);
  return discordGuild({
    id: str(o["id"]),
    name: str(o["name"]),
    approximateMemberCount: typeof o["approximate_member_count"] === "number" ? o["approximate_member_count"] : null,
  });
}
function decodeChannel(raw: unknown): Channel {
  const o = obj(raw);
  return discordChannel({
    id: str(o["id"]),
    name: str(o["name"]),
    type: num(o["type"]),
    parentId: typeof o["parent_id"] === "string" ? o["parent_id"] : null,
    topic: typeof o["topic"] === "string" ? o["topic"] : null,
    permissionOverwrites: [...decodeArray(o["permission_overwrites"], decodePermissionOverwrite)],
  });
}
function decodeRole(raw: unknown): Role {
  const o = obj(raw);
  return discordRole({
    id: str(o["id"]),
    name: str(o["name"]),
    color: num(o["color"]),
    permissions: str(o["permissions"], "0"),
    mentionable: o["mentionable"] === true,
  });
}
function decodeMessage(raw: unknown): Message {
  const o = obj(raw);
  const author = obj(o["author"]);
  return discordMessage({
    id: str(o["id"]),
    channelId: str(o["channel_id"]),
    authorId: str(author["id"]),
    authorName: str(author["username"]),
    authorBot: author["bot"] === true,
    content: str(o["content"]),
  });
}
function decodeCommand(raw: unknown): Command {
  const o = obj(raw);
  return { id: str(o["id"]), name: str(o["name"]), description: str(o["description"]) };
}
function decodeCurrentUser(raw: unknown): CurrentUser {
  const o = obj(raw);
  return { id: str(o["id"]), username: str(o["username"]), bot: o["bot"] === true };
}
function decodePersona(raw: unknown, channelId: string): Persona {
  const o = obj(raw);
  return discordPersona({
    id: str(o["id"]),
    channelId: str(o["channel_id"], channelId),
    name: str(o["name"]),
    token: typeof o["token"] === "string" ? o["token"] : null,
  });
}

async function readRetryAfter(res: Response): Promise<number> {
  try {
    const body = (await res.clone().json()) as { retry_after?: number };
    if (typeof body.retry_after === "number") return body.retry_after * 1000;
  } catch {
    // fall through to header
  }
  const header = res.headers.get("retry-after");
  const seconds = header === null ? 1 : Number(header);
  return Number.isFinite(seconds) ? seconds * 1000 : 1000;
}
function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// ── in-memory binding (token-free dry-run / test harness) ─────────────────────
/** Seed for an in-memory guild. */
export type InMemorySeed = Readonly<{
  guild?: Readonly<{ id?: string; name?: string; memberCount?: number }>;
  channels?: readonly Readonly<{
    id?: string;
    name: string;
    type?: number;
    topic?: string;
    permissionOverwrites?: readonly PermissionOverwrite[];
  }>[];
  roles?: readonly Readonly<{ id?: string; name: string }>[];
}>;

/** A live-readable handle on an in-memory guild for assertions after a run. */
export interface InMemoryHandle {
  readonly transport: DiscordTransport;
  /** Every message created, in order, with the persona name when posted as one. */
  readonly posts: readonly Readonly<{ channelId: string; content: string; as: string }>[];
  /** Every moderation action taken (kick / ban / timeout / untimeout). */
  readonly moderations: readonly Readonly<{ action: string; userId: string }>[];
  /** Every interaction the agent responded to. */
  readonly interactionResponses: readonly Readonly<{ interactionId: string; digest: string }>[];
  memberRolesNow(): ReadonlyMap<string, readonly string[]>;
  channelsNow(): readonly Channel[];
  rolesNow(): readonly Role[];
  personasNow(): readonly Persona[];
  commandsNow(): readonly Command[];
}

/**
 * An in-memory DiscordTransport: a mutable guild model with monotonically
 * numbered ids. Lets the agentic loop run end-to-end with no token and no
 * network — the same interface the live binding satisfies. Used by the dry-run
 * mode of the `discord-organizer` bin and by tests.
 */
export function inMemoryGuild(seed: InMemorySeed = {}): InMemoryHandle {
  const guildId = seed.guild?.id ?? "guild-0";
  const guildName = seed.guild?.name ?? "dry-run guild";
  let counter = 1;
  const nextId = (prefix: string): string => `${prefix}-${counter++}`;

  const channels = new Map<string, Channel>();
  for (const c of seed.channels ?? []) {
    const id = c.id ?? nextId("chan");
    channels.set(id, discordChannel({
      id,
      name: c.name,
      type: c.type ?? CHANNEL_TYPE["text"]!,
      parentId: null,
      topic: c.topic ?? null,
      permissionOverwrites: [...(c.permissionOverwrites ?? [])],
    }));
  }
  const roles = new Map<string, Role>();
  for (const r of seed.roles ?? []) {
    const id = r.id ?? nextId("role");
    roles.set(id, discordRole({ id, name: r.name, color: 0, permissions: "0", mentionable: false }));
  }
  const guildMemberCount = seed.guild?.memberCount ?? null;
  const messages = new Map<string, Message[]>();
  const pins = new Map<string, Set<string>>();
  const personas = new Map<string, Persona>();
  const memberRoles = new Map<string, Set<string>>();
  const commands = new Map<string, Command>();
  const dmChannels = new Map<string, string>();
  const posts: { channelId: string; content: string; as: string }[] = [];
  const moderations: { action: string; userId: string }[] = [];
  const interactionResponses: { interactionId: string; digest: string }[] = [];

  const ensureChannel = (channelId: string): Channel => {
    const channel = channels.get(channelId);
    if (channel === undefined) throw new Error(`no channel ${channelId}`);
    return channel;
  };

  const ensureMsgs = (channelId: string): Message[] => {
    ensureChannel(channelId);
    const existing = messages.get(channelId);
    if (existing !== undefined) return existing;
    const fresh: Message[] = [];
    messages.set(channelId, fresh);
    return fresh;
  };

  const transport: DiscordTransport = {
    async getGuild() {
      return discordGuild({ id: guildId, name: guildName, approximateMemberCount: guildMemberCount });
    },
    async listChannels() {
      return Object.freeze([...channels.values()]);
    },
    async createChannel(_g, b) {
      const id = nextId("chan");
      const channel = discordChannel({
        id, name: b.name, type: b.type ?? CHANNEL_TYPE["text"]!,
        parentId: b.parentId ?? null, topic: b.topic ?? null,
        permissionOverwrites: [...(b.permissionOverwrites ?? [])],
      });
      channels.set(id, channel);
      return channel;
    },
    async modifyChannel(channelId, b) {
      const prev = channels.get(channelId);
      if (prev === undefined) throw new Error(`no channel ${channelId}`);
      const next: Channel = {
        ...prev,
        ...(b.name === undefined ? {} : { name: b.name }),
        ...(b.topic === undefined ? {} : { topic: b.topic }),
        ...(b.parentId === undefined ? {} : { parentId: b.parentId }),
        ...(b.permissionOverwrites === undefined ? {} : { permissionOverwrites: [...b.permissionOverwrites] }),
      };
      channels.set(channelId, next);
      return next;
    },
    async deleteChannel(channelId) {
      channels.delete(channelId);
      messages.delete(channelId);
      pins.delete(channelId);
    },
    async listMessages(channelId, limit = 50) {
      return Object.freeze(ensureMsgs(channelId).slice(-limit).reverse());
    },
    async listPins(channelId) {
      const pinned = pins.get(channelId) ?? new Set<string>();
      return Object.freeze(ensureMsgs(channelId).filter((m) => pinned.has(m.id)));
    },
    async createMessage(channelId, message) {
      const content = digestMessage(toMessageSpec(message));
      const msg = discordMessage({
        id: nextId("msg"), channelId, authorId: "self", authorName: "agent", authorBot: true, content,
      });
      ensureMsgs(channelId).push(msg);
      posts.push({ channelId, content, as: "agent" });
      return msg;
    },
    async editMessage(channelId, messageId, message) {
      const list = ensureMsgs(channelId);
      const i = list.findIndex((m) => m.id === messageId);
      if (i < 0) throw new Error(`no message ${messageId}`);
      const next: Message = { ...list[i]!, content: digestMessage(toMessageSpec(message)) };
      list[i] = next;
      return next;
    },
    async deleteMessage(channelId, messageId) {
      const list = ensureMsgs(channelId);
      const i = list.findIndex((m) => m.id === messageId);
      if (i >= 0) list.splice(i, 1);
    },
    async bulkDeleteMessages(channelId, messageIds) {
      const drop = new Set(messageIds);
      const list = ensureMsgs(channelId);
      messages.set(channelId, list.filter((m) => !drop.has(m.id)));
    },
    async addReaction() {
      // no-op in the model
    },
    async pinMessage(channelId, messageId) {
      const set = pins.get(channelId) ?? new Set<string>();
      set.add(messageId);
      pins.set(channelId, set);
    },
    async unpinMessage(channelId, messageId) {
      pins.get(channelId)?.delete(messageId);
    },
    async listRoles() {
      return Object.freeze([...roles.values()]);
    },
    async createRole(_g, b) {
      const id = nextId("role");
      const role = discordRole({
        id, name: b.name, color: b.color ?? 0, permissions: b.permissions ?? "0", mentionable: b.mentionable ?? false,
      });
      roles.set(id, role);
      return role;
    },
    async deleteRole(_g, roleId) {
      roles.delete(roleId);
    },
    async assignRole(_g, userId, roleId) {
      const set = memberRoles.get(userId) ?? new Set<string>();
      set.add(roleId);
      memberRoles.set(userId, set);
    },
    async removeRole(_g, userId, roleId) {
      memberRoles.get(userId)?.delete(roleId);
    },
    async createPersona(channelId, name) {
      const id = nextId("persona");
      const persona = discordPersona({ id, channelId, name, token: `tok-${id}` });
      personas.set(id, persona);
      return persona;
    },
    async listPersonas(channelId) {
      return Object.freeze([...personas.values()].filter((p) => p.channelId === channelId));
    },
    async postAsPersona(persona, message) {
      const content = digestMessage(toMessageSpec(message));
      posts.push({ channelId: persona.channelId, content, as: persona.name });
      ensureMsgs(persona.channelId).push(discordMessage({
        id: nextId("msg"), channelId: persona.channelId,
        authorId: persona.id, authorName: persona.name, authorBot: true, content,
      }));
    },
    async deletePersona(personaId) {
      personas.delete(personaId);
    },
    async createThread(channelId, b) {
      const id = nextId("thread");
      const channel = discordChannel({
        id, name: b.name, type: b.type ?? CHANNEL_TYPE["publicThread"]!, parentId: channelId, topic: null,
      });
      channels.set(id, channel);
      return channel;
    },
    async kickMember(_g, userId) {
      moderations.push({ action: "kick", userId });
    },
    async banMember(_g, userId) {
      moderations.push({ action: "ban", userId });
    },
    async timeoutMember(_g, userId, untilIso) {
      moderations.push({ action: untilIso === null ? "untimeout" : "timeout", userId });
    },
    async createDM(userId) {
      const existing = dmChannels.get(userId);
      if (existing !== undefined) return existing;
      const id = nextId("dm");
      channels.set(id, discordChannel({
        id,
        name: `dm:${userId}`,
        type: CHANNEL_TYPE["dm"]!,
        parentId: null,
        topic: null,
        permissionOverwrites: [],
      }));
      dmChannels.set(userId, id);
      return id;
    },
    async getApplicationId() {
      return "app-0";
    },
    async getCurrentUser() {
      return { id: "self", username: "agent", bot: true };
    },
    async listCommands() {
      return Object.freeze([...commands.values()]);
    },
    async registerCommand(_a, _g, command) {
      const id = nextId("cmd");
      const registered: Command = { id, name: command.name, description: command.description };
      commands.set(id, registered);
      return registered;
    },
    async deleteCommand(_a, _g, commandId) {
      commands.delete(commandId);
    },
    async respondToInteraction(interactionId, _token, response) {
      interactionResponses.push({ interactionId, digest: digestMessage(response.message ?? {}) });
    },
    async listMyGuilds() {
      return Object.freeze([{ id: guildId, name: guildName, approximateMemberCount: guildMemberCount }]);
    },
  };

  return {
    transport,
    posts,
    moderations,
    interactionResponses,
    memberRolesNow: () => new Map([...memberRoles.entries()].map(([userId, roles]) => [userId, Object.freeze([...roles])])),
    channelsNow: () => Object.freeze([...channels.values()]),
    rolesNow: () => Object.freeze([...roles.values()]),
    personasNow: () => Object.freeze([...personas.values()]),
    commandsNow: () => Object.freeze([...commands.values()]),
  };
}
