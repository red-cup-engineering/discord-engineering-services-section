/**
 * holography — the Discord bot credential projected as a charge reading.
 *
 * Sibling of @emsenn/organizing-with-llm-agents/holography (the inference host):
 * where that projects an inference endpoint's api key, this projects a Discord
 * bot token — whether it is present, never its value. Discord authenticates one
 * bot application with a single token sent as `Authorization: Bot <token>`; that
 * token is resolved here (and used only in ./transport and ./gateway, the two
 * side-effecting boundaries) and never enters a persisted shape.
 *
 * Redaction law — presence, never value: a resolved token may carry its secret
 * only for the duration of a call; every projection holds only
 * { present, redacted: true }.
 */
import { type ChargeCarrier, bottom, mark, witnessedPotential } from "@emsenn/relating";

/** The env var names a Discord bot token may be resolved from, most-preferred first. */
export const DISCORD_TOKEN_ENV = Object.freeze([
  "DISCORD_BOT_TOKEN",
  "DISCORD_TOKEN",
]) as readonly string[];

/** A read-only environment map: variable names to values or undefined. */
export type EnvLike = Readonly<Record<string, string | undefined>>;

/** Injectable host facilities for projection: an environment map and a fixed now. */
export type HolographyOptions = Readonly<{
  env?: EnvLike;
  now?: string;
}>;

/**
 * A resolved bot token carrying its secret: the env var it came from, the raw
 * value, and when it was resolved. Held only for the duration of a call.
 */
export type BotTokenBearer = Readonly<{
  envVarName: string;
  value: string;
  resolvedAt: string;
}>;

/**
 * A redacted projection of the bot token: the env var name, resolution time,
 * and whether a token was present — never the value, with redacted always true.
 */
export type BotTokenProjection = Readonly<{
  envVarName: string | null;
  resolvedAt: string;
  present: boolean;
  redacted: true;
}>;

function readProcessEnv(): EnvLike {
  return process.env as EnvLike;
}

function nowIso(): string {
  return new Date().toISOString();
}

/**
 * Resolve a bot token from the first DISCORD_TOKEN_ENV variable that holds a
 * non-empty value. Returns null when none is set. This and the redacted
 * projection are the only readers of the secret.
 */
export function resolveBotToken(options: HolographyOptions = {}): BotTokenBearer | null {
  const env = options.env ?? readProcessEnv();
  const resolvedAt = options.now ?? nowIso();
  for (const envVarName of DISCORD_TOKEN_ENV) {
    const value = env[envVarName];
    if (typeof value === "string" && value.length > 0) {
      return { envVarName, value, resolvedAt };
    }
  }
  return null;
}

/** Project the bot token's presence as a redacted reading — never the value. */
export function botTokenProjection(options: HolographyOptions = {}): BotTokenProjection {
  const bearer = resolveBotToken(options);
  const resolvedAt = options.now ?? nowIso();
  if (bearer === null) {
    return { envVarName: null, resolvedAt, present: false, redacted: true };
  }
  return { envVarName: bearer.envVarName, resolvedAt: bearer.resolvedAt, present: true, redacted: true };
}

/** The bilattice charge of the credential: present → witnessed potential, absent → ⊥. */
export function botTokenCharge(options: HolographyOptions = {}): ChargeCarrier {
  const projection = botTokenProjection(options);
  return projection.present
    ? witnessedPotential(mark({ discordBotToken: "present", via: projection.envVarName }))
    : bottom;
}
