#!/usr/bin/env node

import { readFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { identifyTurntideIslandsRecord as semanticId } from "./turntide-islands-record-semantic-id.mjs";
import { recordWitnessJournalBatch } from "@red-cup-engineering/witness-journal-document-service";
import { turntideWitnessJournalBindingFromEnvironment } from "@causeway-services/turntide-witness-journal-binding-service";

const ROOT = resolve(process.env.TURNTIDE_ISLANDS_SETTLEMENT_ROOT ?? process.cwd());
const PRODUCT_PATH = join(ROOT, "content/products/discord-onboarding.json");
const API = "https://discord.com/api/v10";
const TTI = "urn:ame:turntide-islands";
const ACCOUNT = "eip155:31337:0xcfe1b9960ddbbe2b95e48114c281d7f24eb87b4d";

export function discordOnboardingMessage(product) {
  if (product?.type !== "TTIDiscordOnboardingSurface" || product?.version !== 1 || product?.operator !== TTI || product?.marker !== "TTI-ONBOARDING-2026-01" || product?.privacy?.ordinaryMessagesResold !== false || product?.privacy?.ordinaryParticipationIsConsent !== false || product?.privacy?.zeloRosterCopiesMessageText !== false || product?.privacy?.automaticCohortProfiling !== false) throw new TypeError("TTI onboarding product is incomplete");
  const content = [
    "**Welcome to Turntide Islands**", "",
    "We are people trying to understand, endure, and build through climate breakdown together. TTI is part neighborhood porch, part field station, part strange little island chain: conversation is welcome, useful knowledge gets cared for, and experiments should leave honest receipts.", "",
    "**Do one thing now**",
    "- Say hello in <#1184863861065658422>: what place, practice, question, or project are you carrying?",
    "- Bring a question to <#1396155279208484997>, or use `/locality-pilot` for a deliberately retained, no-charge locality question.",
    "- Share music and culture in <#1266775258808189025>, or ask for channel and role help in <#1346508996667768853>.", "",
    "**Follow the work**",
    "- <#1529174202597249125> — witnessed TTI updates",
    "- <#1529174199971610855> — Union-wide news",
    "- <#1528099832143544381> and the weather desk — recurring observations and prompts",
    "- <#1519620764695793876> and the Knowledge Vault — slower discussion, sources, briefings, and archive work", "",
    "**Zelo is the helper, not the host**",
    "Mention @Zelo when you want an operational request routed. People remain responsible for welcome, judgment, conflict, care, and the direction of this community.", "",
    "Ordinary messages, reactions, roles, and participation are not consent to sell knowledge, a bid, payment, or permission to profile you. Deliberate contribution and commercial paths explain their own terms before anything is retained or acted on.", "",
    "TTI does not automatically profile members. Union Media auctions are still closed, and the Knowledge Vault's founding checkout is still closed.", "",
    `Marker: ${product.marker}`,
  ].join("\n");
  if (content.length > 2000) throw new TypeError("TTI onboarding message exceeds Discord's content limit");
  return content;
}

export async function launchDiscordOnboarding(options = {}) {
  const product = options.product ?? JSON.parse(await readFile(options.productPath ?? PRODUCT_PATH, "utf8"));
  const content = discordOnboardingMessage(product);
  if (options.live !== true) return Object.freeze({ type: "TTIDiscordOnboardingPlan", productId: product.id, channelId: product.channel.id, content, externalEffects: [] });
  if (!options.token || !options.guildId || !options.witnessJournalAgentUrl) throw new Error("live TTI onboarding requires Discord token, guild, and contracted witness-journal RDF provider");
  if (options.guildId !== product.guildId) throw new Error("TTI onboarding guild differs from admitted product");
  const recordedAt = options.recordedAt ?? new Date().toISOString();
  const channels = await api(options.token, "GET", `/guilds/${options.guildId}/channels`);
  const channel = channels.find((row) => row.id === product.channel.id && row.name === product.channel.name && row.parent_id === product.channel.categoryId && row.type === 0);
  if (!channel) throw new Error("declared TTI onboarding channel is absent or moved");
  const messages = await api(options.token, "GET", `/channels/${channel.id}/messages?limit=50`);
  let message = messages.find((row) => String(row.content ?? "").includes(product.marker));
  let messageCreated = false, messageReconciled = false;
  if (!message) { message = await api(options.token, "POST", `/channels/${channel.id}/messages`, { content, allowed_mentions: { parse: [] } }); messageCreated = true; }
  else if (message.content !== content) { message = await api(options.token, "PATCH", `/channels/${channel.id}/messages/${message.id}`, { content, allowed_mentions: { parse: [] } }); messageReconciled = true; }
  const body = { type: "TTIDiscordOnboardingReceipt", version: 1, status: "live", recordedAt, operator: TTI, productId: product.id, guildId: options.guildId, categoryId: product.channel.categoryId, channelId: channel.id, messageId: message.id, marker: product.marker, messageCreated, messageReconciled, ordinaryMessageResaleAuthorized: false, commercialCohortProfilingAuthorized: false, paymentOrEntitlementCreated: false, revenueRecognized: false, profitRecognized: false };
  const graph = semanticId(body);
  const witnessJournal = options.witnessJournal ?? turntideWitnessJournalBindingFromEnvironment();
  await recordWitnessJournalBatch({ agentUrl: options.witnessJournalAgentUrl, ...(witnessJournal ?? {}), batch: { settlement: ACCOUNT, graph, recordedAt, document: body, assertions: [{ subject: TTI, predicate: "urn:emsenn:venture:discord-onboarding-surface", object: { kind: "iri", value: graph } }] } });
  return Object.freeze({ ...body, receiptId: graph });
}

async function api(token, method, route, body) {
  const response = await fetch(`${API}${route}`, { method, headers: { authorization: `Bot ${token}`, "content-type": "application/json", "user-agent": "@coesite-operations/turntide-islands-community-operations-service onboarding" }, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await response.text(); if (!response.ok) throw new Error(`Discord ${method} ${route} -> ${response.status}: ${text.slice(0, 400)}`); return text ? JSON.parse(text) : null;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const result = await launchDiscordOnboarding({ live: process.argv.includes("--live"), token: process.env.DISCORD_BOT_TOKEN ?? process.env.DISCORD_TOKEN, guildId: process.env.DISCORD_GUILD_ID, witnessJournalAgentUrl: process.env.WITNESS_JOURNAL_RDF_AGENT });
  process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
}
