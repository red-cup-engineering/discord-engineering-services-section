/**
 * gateway — the thin Discord Gateway v10 receive side.
 *
 * The second side-effecting boundary (with ./transport). It opens the gateway
 * websocket, performs the HELLO → heartbeat → IDENTIFY handshake, and decodes the
 * dispatch events the agent reacts to (chiefly MESSAGE_CREATE) into small typed
 * carriers. It holds no domain logic: it hands each event to an `onEvent`
 * callback, which ./tending turns into an agentic run. The bot token is resolved
 * via ./holography and used only as the IDENTIFY credential.
 */
import { resolveBotToken, type HolographyOptions } from "./holography.mjs";

const GATEWAY_URL = "wss://gateway.discord.gg/?v=10&encoding=json";

/** Gateway intent bit flags (the subset autonomy needs). */
export const INTENT = Object.freeze({
  guilds: 1 << 0,
  guildMembers: 1 << 1,
  guildModeration: 1 << 2,
  guildMessages: 1 << 9,
  guildMessageReactions: 1 << 10,
  messageContent: 1 << 15,
}) as Readonly<Record<string, number>>;

/** The default intents for a tending agent: guild structure, members (for welcome
 *  automation), messages, content, and reactions. `guildMembers` and
 *  `messageContent` are privileged — enable them on the bot's application page. */
export const DEFAULT_INTENTS =
  INTENT["guilds"]! | INTENT["guildMembers"]! | INTENT["guildMessages"]! |
  INTENT["messageContent"]! | INTENT["guildMessageReactions"]!;

/** A decoded guild message event — the trigger for an autonomous pulse. */
export type GuildMessageEvent = Readonly<{
  type: "message";
  guildId: string;
  channelId: string;
  messageId: string;
  authorId: string;
  authorName: string;
  authorBot: boolean;
  content: string;
}>;

/** A member joined the guild — the trigger for welcome automation. */
export type MemberJoinEvent = Readonly<{
  type: "member-join";
  guildId: string;
  userId: string;
  userName: string;
  bot: boolean;
}>;

/** An interaction: a slash command invocation, a button click, or a menu choice. */
export type InteractionEvent = Readonly<{
  type: "interaction";
  guildId: string;
  channelId: string;
  interactionId: string;
  interactionToken: string;
  /** 2 = application (slash) command, 3 = message component (button/select). */
  interactionType: number;
  /** the command name (for slash commands). */
  commandName: string | null;
  /** the component custom_id (for buttons/selects). */
  customId: string | null;
  /** selected values (for select menus). */
  values: readonly string[];
  userId: string;
  userName: string;
}>;

/** Any other dispatch event, passed through with its raw payload. */
export type RawDispatchEvent = Readonly<{
  type: "dispatch";
  name: string;
  payload: unknown;
}>;

export type GatewayEvent = GuildMessageEvent | MemberJoinEvent | InteractionEvent | RawDispatchEvent;

/** A live gateway connection. */
export interface GatewayConnection {
  /** Close the socket and stop heartbeating. */
  close(): void;
}

/** Options for connecting the gateway. */
export type GatewayOptions = HolographyOptions & {
  /** Intents bitfield; defaults to DEFAULT_INTENTS. */
  readonly intents?: number;
  /** Called for every decoded dispatch event. */
  readonly onEvent: (event: GatewayEvent) => void;
  /** Called once the READY frame arrives, with the bot's own user id. */
  readonly onReady?: (selfUserId: string) => void;
  /** Called on socket error or non-recoverable close. */
  readonly onClose?: (reason: string) => void;
  /** Injectable WebSocket constructor (defaults to the global). */
  readonly webSocket?: typeof WebSocket;
};

type GatewayFrame = { op: number; d?: unknown; s?: number | null; t?: string | null };

function asObject(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === "object" ? (value as Record<string, unknown>) : {};
}
function asString(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value : fallback;
}

function decodeMemberAdd(payload: unknown): MemberJoinEvent | null {
  const d = asObject(payload);
  const guildId = asString(d["guild_id"]);
  const user = asObject(d["user"]);
  if (guildId === "" || asString(user["id"]) === "") return null;
  return {
    type: "member-join",
    guildId,
    userId: asString(user["id"]),
    userName: asString(user["username"]),
    bot: user["bot"] === true,
  };
}

function decodeInteraction(payload: unknown): InteractionEvent | null {
  const d = asObject(payload);
  const guildId = asString(d["guild_id"]);
  if (guildId === "") return null;
  const data = asObject(d["data"]);
  const member = asObject(d["member"]);
  const user = asObject(member["user"] ?? d["user"]);
  const valuesRaw = data["values"];
  return {
    type: "interaction",
    guildId,
    channelId: asString(d["channel_id"]),
    interactionId: asString(d["id"]),
    interactionToken: asString(d["token"]),
    interactionType: typeof d["type"] === "number" ? d["type"] : 0,
    commandName: typeof data["name"] === "string" ? data["name"] : null,
    customId: typeof data["custom_id"] === "string" ? data["custom_id"] : null,
    values: Array.isArray(valuesRaw) ? valuesRaw.filter((v): v is string => typeof v === "string") : [],
    userId: asString(user["id"]),
    userName: asString(user["username"]),
  };
}

function decodeMessageCreate(payload: unknown): GuildMessageEvent | null {
  const d = asObject(payload);
  const guildId = asString(d["guild_id"]);
  if (guildId === "") return null; // DM or non-guild; tending operates guilds
  const author = asObject(d["author"]);
  return {
    type: "message",
    guildId,
    channelId: asString(d["channel_id"]),
    messageId: asString(d["id"]),
    authorId: asString(author["id"]),
    authorName: asString(author["username"]),
    authorBot: author["bot"] === true,
    content: asString(d["content"]),
  };
}

/**
 * Connect to the Discord gateway and dispatch decoded events to `onEvent`. The
 * handshake (HELLO → periodic heartbeat → IDENTIFY) is handled internally;
 * MESSAGE_CREATE frames are decoded into GuildMessageEvent, everything else is
 * passed through as a RawDispatchEvent. Throws when no bot token is present.
 */
export function connectGateway(options: GatewayOptions): GatewayConnection {
  const bearer = resolveBotToken(options);
  if (bearer === null) {
    throw new Error("discord gateway: no bot token present (set DISCORD_BOT_TOKEN or DISCORD_TOKEN)");
  }
  const intents = options.intents ?? DEFAULT_INTENTS;
  const Socket = options.webSocket ?? WebSocket;
  const socket = new Socket(GATEWAY_URL);

  let heartbeatTimer: ReturnType<typeof setInterval> | null = null;
  let lastSeq: number | null = null;
  let closed = false;

  const send = (frame: GatewayFrame): void => {
    if (socket.readyState === socket.OPEN) socket.send(JSON.stringify(frame));
  };
  const stopHeartbeat = (): void => {
    if (heartbeatTimer !== null) {
      clearInterval(heartbeatTimer);
      heartbeatTimer = null;
    }
  };

  socket.addEventListener("message", (raw: MessageEvent) => {
    let frame: GatewayFrame;
    try {
      frame = JSON.parse(typeof raw.data === "string" ? raw.data : String(raw.data)) as GatewayFrame;
    } catch {
      return;
    }
    if (typeof frame.s === "number") lastSeq = frame.s;

    switch (frame.op) {
      case 10: { // HELLO
        const interval = Number(asObject(frame.d)["heartbeat_interval"] ?? 41250);
        heartbeatTimer = setInterval(() => send({ op: 1, d: lastSeq }), interval);
        send({
          op: 2,
          d: {
            token: bearer.value,
            intents,
            properties: { os: "linux", browser: "organizing-with-discord", device: "organizing-with-discord" },
          },
        });
        break;
      }
      case 1: // server requests an immediate heartbeat
        send({ op: 1, d: lastSeq });
        break;
      case 0: { // dispatch
        const name = asString(frame.t);
        if (name === "READY") {
          const self = asObject(asObject(frame.d)["user"]);
          options.onReady?.(asString(self["id"]));
          break;
        }
        if (name === "MESSAGE_CREATE") {
          const event = decodeMessageCreate(frame.d);
          if (event !== null) options.onEvent(event);
          break;
        }
        if (name === "GUILD_MEMBER_ADD") {
          const event = decodeMemberAdd(frame.d);
          if (event !== null) options.onEvent(event);
          break;
        }
        if (name === "INTERACTION_CREATE") {
          const event = decodeInteraction(frame.d);
          if (event !== null) options.onEvent(event);
          break;
        }
        options.onEvent({ type: "dispatch", name, payload: frame.d });
        break;
      }
      case 7: // reconnect requested
      case 9: // invalid session
        if (!closed) options.onClose?.(`gateway asked to ${frame.op === 7 ? "reconnect" : "re-identify"}`);
        break;
      default:
        break;
    }
  });

  socket.addEventListener("close", (event) => {
    stopHeartbeat();
    const code = (event as { code?: number }).code ?? 0;
    if (!closed) options.onClose?.(`gateway closed (${code})`);
  });
  socket.addEventListener("error", () => {
    if (!closed) options.onClose?.("gateway socket error");
  });

  return {
    close() {
      closed = true;
      stopHeartbeat();
      try {
        socket.close();
      } catch {
        // already closed
      }
    },
  };
}
