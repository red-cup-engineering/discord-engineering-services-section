/**
 * witnessing — project a Discord server's observable state into a settled
 * measurement of its political economy.
 *
 * The measurement analogue of ./holography: where that reads the bot credential
 * as a charge, this reads the GUILD as charges — its sixteen capital forms and
 * the capital.md §13 evaluation framework (./capital), settled into the same
 * @emsenn/relating topology and @emsenn/organizing-with-agents data mount the
 * agents already dream over. `observeServer` is the only IO (it reuses the
 * transport); everything downstream is the pure projection ./capital computes.
 *
 * The reading is governed by the thesis: Discord's distinctive capital is
 * DEPENDENCY capital, extractive when what the community built cannot leave. So
 * the witness foregrounds the enclosure surface — buried knowledge in the weak
 * archive (pins), trapped vs durable capital — and writes it where the community
 * (and the agents' later dreaming) can act on it.
 */
import { mark, utterance, valueOf, type UtteranceCarrier } from "@emsenn/relating";
import { appendLog, dataMountRoot, type JsonValue } from "@emsenn/organizing-with-agents/mount";
import type { DiscordTransport } from "./transport.mjs";
import {
  classifyKnowledge,
  isKnowledgeChannel,
  settleMeasurement,
  type ChannelObservation,
  type KnowledgeCandidate,
  type ServerMeasurement,
  type ServerObservation,
} from "./capital.mjs";
import { guildTerm } from "./topology.mjs";

const TEXT_CHANNEL_TYPES = new Set([0, 5, 11, 15]); // text, announcement, public thread, forum
const HAS_LINK = /\bhttps?:\/\//i;

/** Options bounding an observation's reads. */
export type ObserveOptions = Readonly<{
  /** messages to sample per channel (default 50, max 100). */
  messageLimit?: number;
  /** max channels to read messages/pins from (default 40). */
  maxChannels?: number;
}>;

/**
 * Observe a guild's readable state through the transport: its channels and the
 * recent message shape per channel, its roles, its webhook count, and — the
 * enclosure surface — the pinned messages that form its weak archive, each
 * classified as a buried-knowledge candidate. This is the only side-effecting
 * function here.
 */
export async function observeServer(
  transport: DiscordTransport,
  guildId: string,
  options: ObserveOptions = {},
): Promise<ServerObservation> {
  const messageLimit = Math.min(100, Math.max(1, options.messageLimit ?? 50));
  const maxChannels = options.maxChannels ?? 40;

  const guild = await transport.getGuild(guildId);
  const allChannels = await transport.listChannels(guildId);
  const roles = await transport.listRoles(guildId);
  const textChannels = allChannels.filter((c) => TEXT_CHANNEL_TYPES.has(c.type)).slice(0, maxChannels);

  const candidates: KnowledgeCandidate[] = [];
  let webhookCount = 0;

  const channelObs: ChannelObservation[] = await Promise.all(
    allChannels.map(async (channel): Promise<ChannelObservation> => {
      if (!TEXT_CHANNEL_TYPES.has(channel.type) || !textChannels.includes(channel)) {
        return { id: channel.id, name: channel.name, type: channel.type, topic: channel.topic, pinnedCount: 0, messageCount: 0, humanAuthors: 0, botAuthors: 0, questionCount: 0, linkCount: 0 };
      }
      const [messages, pins, webhooks] = await Promise.all([
        transport.listMessages(channel.id, messageLimit).catch(() => []),
        transport.listPins(channel.id).catch(() => []),
        transport.listPersonas(channel.id).catch(() => []),
      ]);
      webhookCount += webhooks.length;
      const humans = new Set<string>();
      const bots = new Set<string>();
      let questionCount = 0;
      let linkCount = 0;
      for (const m of messages) {
        (m.authorBot ? bots : humans).add(m.authorId);
        if (m.content.includes("?")) questionCount++;
        if (HAS_LINK.test(m.content)) linkCount++;
      }
      const knowledgeChannel = isKnowledgeChannel({ id: channel.id, name: channel.name, type: channel.type, topic: channel.topic, pinnedCount: pins.length, messageCount: messages.length, humanAuthors: humans.size, botAuthors: bots.size, questionCount, linkCount });
      for (const pin of pins) {
        const kind = classifyKnowledge(pin.content) ?? (knowledgeChannel ? "documentation" : null);
        if (kind !== null) {
          candidates.push({ channelId: channel.id, channelName: channel.name, messageId: pin.id, author: pin.authorName, content: pin.content, kind });
        }
      }
      return { id: channel.id, name: channel.name, type: channel.type, topic: channel.topic, pinnedCount: pins.length, messageCount: messages.length, humanAuthors: humans.size, botAuthors: bots.size, questionCount, linkCount };
    }),
  );

  return Object.freeze({
    guildId,
    guildName: guild.name,
    channels: Object.freeze(channelObs),
    roleNames: Object.freeze(roles.map((r) => r.name)),
    webhookCount,
    memberCount: guild.approximateMemberCount,
    candidates: Object.freeze(candidates),
  });
}

/** Project a settled measurement into @emsenn/relating utterances: the guild
 *  exhibits each capital form (carrying its charge), and the guild is read on
 *  each §13 criterion. These admit onto the same meme floor as the agent. */
export function projectMeasurement(measurement: ServerMeasurement): readonly UtteranceCarrier[] {
  const guild = guildTerm(measurement.guildId);
  const formEdges = measurement.capital.map((reading) =>
    utterance(mark({ subject: guild, object: `capital.${reading.form}`, charge: valueOf(reading.charge).name }), mark("discord.guild.exhibits-capital")));
  const criterionEdges = measurement.criteria.map((reading) =>
    utterance(mark({ subject: guild, object: `criterion.${reading.criterion}`, status: reading.status }), mark("discord.guild.evaluated-on")));
  return Object.freeze([...formEdges, ...criterionEdges]);
}

/** A measurement plus the topology it admits. */
export type WitnessResult = Readonly<{
  observation: ServerObservation;
  measurement: ServerMeasurement;
  utterances: readonly UtteranceCarrier[];
}>;

/** Observe, settle, and project in one call. `exportedCount` is how many buried
 *  items have already been rescued to durable form (raises exportability). */
export async function witnessServer(
  transport: DiscordTransport,
  guildId: string,
  options: ObserveOptions & { exportedCount?: number } = {},
): Promise<WitnessResult> {
  const observation = await observeServer(transport, guildId, options);
  const measurement = settleMeasurement(observation, options.exportedCount ?? 0);
  return Object.freeze({ observation, measurement, utterances: projectMeasurement(measurement) });
}

/** Write a measurement to the shared data mount as findings the community and the
 *  agents' dreaming can read back: one capital reading and one criterion reading
 *  per line, plus the composite verdict. */
export async function recordMeasurement(
  root: string,
  namespace: string,
  agentId: string,
  measurement: ServerMeasurement,
  now: string,
): Promise<number> {
  const mount = dataMountRoot({ root });
  const entries: JsonValue[] = [
    { t: now, kind: "measurement", session: agentId, guild: measurement.guildId, enclosure: measurement.enclosure, dependency: measurement.dependency, buried: measurement.candidates.length, verdict: measurement.verdict },
    ...measurement.capital.map((c) => ({ t: now, kind: "capital", session: agentId, guild: measurement.guildId, form: c.form, durable: c.durable, score: c.score, charge: valueOf(c.charge).name } satisfies JsonValue)),
    ...measurement.criteria.map((c) => ({ t: now, kind: "criterion", session: agentId, guild: measurement.guildId, criterion: c.criterion, status: c.status, charge: valueOf(c.charge).name } satisfies JsonValue)),
  ];
  await appendLog(mount, namespace, entries, now);
  return entries.length;
}
