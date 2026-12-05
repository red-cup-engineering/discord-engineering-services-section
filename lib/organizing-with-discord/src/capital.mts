/**
 * capital — the political economy of a Discord server, made into carriers.
 *
 * This module is the corpus's theory of Discord, not an invented metric set. It
 * encodes, verbatim from
 *   library/applied-sciences/communication/content/discord/capital.md
 *   ("What Is the Capital of Discord?")
 * and discord.md ("Discord as Social-Technical Infrastructure"):
 *
 *   - CAPITAL_FORMS — the §2 sixteen forms of capital a server holds, each tagged
 *     with who accumulates it and whether it is community-DURABLE or platform-
 *     TRAPPED/extractive (dependency, data, platform, infrastructure capital).
 *   - EVALUATION_CRITERIA — the §13 evaluation framework, the diagnostic the
 *     agents answer for the community.
 *   - DURABLE_VS_TRAPPED — the §12 table pairing durable capital the community
 *     can own against the platform-trapped form Discord captures.
 *   - AUTOMATABLE / HUMAN_ONLY — the §12 boundary the agents MUST hold.
 *   - ARCHIVE_ELSEWHERE / ENCLOSED_OBJECTS — what §12/§6 say to rescue out of the
 *     weak archive (the "anti-archive") into durable, exportable form.
 *
 * Pure: scoring functions read a ServerObservation (built by ./witnessing from
 * the transport) and project per-form and per-criterion readings as bilattice
 * charges. The thesis governs the reading: Discord's distinctive capital is
 * DEPENDENCY capital, extractive exactly when what the community built cannot be
 * exported, governed, or reproduced elsewhere — so high archival capital with low
 * exportability is the signature of enclosure, not health.
 */
import { bottom, joinKnowledge, mark, negate, witnessedPotential, type ChargeCarrier } from "@emsenn/relating";

// ── the sixteen capital forms (capital.md §2) ────────────────────────────────
/** Who chiefly accumulates a capital form. */
export type Accumulator = "platform" | "owners" | "moderators" | "members" | "developers" | "creators";

/** One form of capital a server holds. `durable` true = the community can own and
 *  export it; false = platform-trapped or extractive (the enclosure surface). */
export type CapitalForm = Readonly<{
  key: string;
  label: string;
  /** what it means on the server, condensed from the §2 table. */
  meaning: string;
  accumulator: Accumulator;
  /** community-durable (ownable/exportable) vs platform-trapped/extractive. */
  durable: boolean;
}>;

export const CAPITAL_FORMS: readonly CapitalForm[] = Object.freeze([
  { key: "financial", label: "Financial", meaning: "subscriptions, paid products, sponsored content, valuation", accumulator: "platform", durable: false },
  { key: "platform", label: "Platform", meaning: "proprietary control over servers, APIs, permissions, identity, payment", accumulator: "platform", durable: false },
  { key: "infrastructure", label: "Infrastructure", meaning: "text/voice/video, storage, uptime, trust-and-safety systems", accumulator: "platform", durable: false },
  { key: "network", label: "Network", meaning: "member density, social graph, interlocking friend groups", accumulator: "owners", durable: false },
  { key: "social", label: "Social", meaning: "trust, reputation, friendships, regularity, insider status", accumulator: "members", durable: true },
  { key: "affective", label: "Affective", meaning: "belonging, gratitude, comfort, loyalty, obligation", accumulator: "members", durable: true },
  { key: "attention", label: "Attention", meaning: "notifications, pings, roles, channels, presence, routines", accumulator: "platform", durable: false },
  { key: "reputational", label: "Reputational", meaning: "roles, badges, booster/mod status, verified identity", accumulator: "members", durable: false },
  { key: "data", label: "Data", meaning: "messages, metadata, activity, purchases, moderation decisions", accumulator: "platform", durable: false },
  { key: "moderation", label: "Moderation", meaning: "rules, sanctions, norms, mod teams, anti-spam, trust infrastructure", accumulator: "moderators", durable: true },
  { key: "organizational", label: "Organizational", meaning: "onboarding, documentation, channel architecture, bot workflows, routines", accumulator: "owners", durable: true },
  { key: "community", label: "Community", meaning: "dense collective capacity: people who can act, learn, care together", accumulator: "members", durable: true },
  { key: "symbolic", label: "Symbolic", meaning: "names, badges, custom emoji, server identity, prestige roles", accumulator: "members", durable: false },
  { key: "technical", label: "Technical/developer", meaning: "bots, apps, integrations, API knowledge, installed base", accumulator: "developers", durable: false },
  { key: "archival", label: "Archival", meaning: "searchable histories, FAQs, lore, decisions, support answers, memory", accumulator: "members", durable: true },
  { key: "dependency", label: "Dependency", meaning: "switching costs: habits, roles, logs, bots, social graph, rituals, identity", accumulator: "platform", durable: false },
]);

export const CAPITAL_FORM_KEYS = Object.freeze(CAPITAL_FORMS.map((f) => f.key)) as readonly string[];

// ── the §13 evaluation framework ─────────────────────────────────────────────
/** One diagnostic question from capital.md §13. */
export type EvaluationCriterion = Readonly<{ key: string; question: string; aboutEnclosure: boolean }>;

export const EVALUATION_CRITERIA: readonly EvaluationCriterion[] = Object.freeze([
  { key: "value-produced", question: "What relationships, knowledge, support, culture, or coordination does the server produce?", aboutEnclosure: false },
  { key: "value-captured", question: "Who benefits — Discord, owners, creators, members, moderators, bot developers, the public?", aboutEnclosure: false },
  { key: "labor-burden", question: "How many hours of admin, moderation, care, onboarding, and documentation are required?", aboutEnclosure: false },
  { key: "moderator-sustainability", question: "Are moderators paid, rotated, trained, protected, and able to rest?", aboutEnclosure: false },
  { key: "affective-health", question: "Does the server produce belonging without guilt, panic, shame, or compulsive availability?", aboutEnclosure: false },
  { key: "community-autonomy", question: "Can the community make decisions, replace leaders, appeal bans, and govern monetization?", aboutEnclosure: false },
  { key: "platform-dependency", question: "What breaks if Discord bans the server, changes policy, or suffers an outage?", aboutEnclosure: true },
  { key: "exportability", question: "Can archives, docs, roles, member contacts, and governance records be moved?", aboutEnclosure: true },
  { key: "governance-legitimacy", question: "Who writes rules, enforces them, reviews enforcement, and controls owner/admin power?", aboutEnclosure: false },
  { key: "privacy", question: "What data do Discord, admins, mods, and bots collect? Is consent meaningful?", aboutEnclosure: false },
  { key: "safety", question: "Can the server manage harassment, raids, scams, doxxing, and crisis escalation?", aboutEnclosure: false },
  { key: "monetization-ethics", question: "Are payments transparent? Are essential functions free? Are mods compensated?", aboutEnclosure: false },
  { key: "resistance-to-enclosure", question: "Does the community keep a website, wiki, email list, backup archive, or open-protocol bridge?", aboutEnclosure: true },
  { key: "mutual-aid-capacity", question: "Can the server coordinate real help without exposing vulnerable people?", aboutEnclosure: false },
  { key: "durable-knowledge", question: "Are important answers, guides, and histories moved out of chat into stable formats?", aboutEnclosure: true },
  { key: "open-web-relation", question: "Does Discord supplement public infrastructure or replace it?", aboutEnclosure: true },
]);

// ── §12 durable vs platform-trapped ──────────────────────────────────────────
export const DURABLE_VS_TRAPPED: readonly Readonly<{ durable: string; trapped: string }>[] = Object.freeze([
  { durable: "opt-in email list", trapped: "Discord roles" },
  { durable: "public website or wiki", trapped: "channel archives" },
  { durable: "downloaded docs", trapped: "bot configurations" },
  { durable: "member skills directory with consent", trapped: "server social graph" },
  { durable: "governance documents", trapped: "mod logs" },
  { durable: "shared protocols", trapped: "boost levels" },
  { durable: "paid staff capacity", trapped: "Nitro-based status" },
  { durable: "external calendar", trapped: "Discord event routines" },
  { durable: "public educational materials", trapped: "emoji/sticker culture" },
  { durable: "legal/fiscal organization", trapped: "server ownership" },
]);

// ── §12 the automate / keep-human boundary (the agents MUST hold this) ────────
/** Concerns the agent MAY automate (capital.md §12). */
export const AUTOMATABLE: readonly string[] = Object.freeze([
  "spam filtering", "basic role assignment", "reminders", "event scheduling", "FAQ retrieval", "low-stakes onboarding",
]);

/** Concerns the agent must NEVER automate — these stay human-led (capital.md §12). */
export const HUMAN_ONLY: readonly string[] = Object.freeze([
  "conflict mediation", "trauma response", "care", "political judgment", "ban appeals", "restorative processes", "crisis prioritization", "governance legitimacy",
]);

// ── §12/§6 what to rescue out of the anti-archive ────────────────────────────
/** Knowledge kinds to archive elsewhere, in durable exportable form (§12). */
export const ARCHIVE_ELSEWHERE: readonly string[] = Object.freeze([
  "rules", "onboarding guides", "public FAQs", "meeting notes", "decisions", "documentation",
  "code", "bot configuration notes", "emergency protocols", "community histories",
]);

/** Objects Discord encloses — hard to export, the enclosure surface (§6). */
export const ENCLOSED_OBJECTS: readonly string[] = Object.freeze([
  "social graph", "archives", "roles and permissions", "bot configurations",
  "habits", "identity", "moderation records", "community memory",
]);

// ── observation (built by ./witnessing from the transport) ───────────────────
/** What we observed in one channel — the readable subset that bears on capital. */
export type ChannelObservation = Readonly<{
  id: string;
  name: string;
  type: number;
  topic: string | null;
  pinnedCount: number;
  messageCount: number;
  humanAuthors: number;
  botAuthors: number;
  questionCount: number;
  linkCount: number;
}>;

/** A pinned/important message — a buried-knowledge candidate (the anti-archive). */
export type KnowledgeCandidate = Readonly<{
  channelId: string;
  channelName: string;
  messageId: string;
  author: string;
  content: string;
  /** which ARCHIVE_ELSEWHERE kind it looks like, if any. */
  kind: string | null;
}>;

/** The full observation of a guild's observable state. */
export type ServerObservation = Readonly<{
  guildId: string;
  guildName: string;
  channels: readonly ChannelObservation[];
  roleNames: readonly string[];
  webhookCount: number;
  memberCount: number | null;
  candidates: readonly KnowledgeCandidate[];
}>;

// ── readings ──────────────────────────────────────────────────────────────────
/** A per-form capital reading: a 0..1 presence score and its bilattice charge. */
export type CapitalReading = Readonly<{
  form: string;
  label: string;
  durable: boolean;
  score: number;
  charge: ChargeCarrier;
  evidence: string;
}>;

/** A per-criterion diagnostic reading. */
export type CriterionStatus = "strong" | "weak" | "absent" | "contested";
export type CriterionReading = Readonly<{
  criterion: string;
  question: string;
  status: CriterionStatus;
  charge: ChargeCarrier;
  note: string;
}>;

/** The whole settled measurement of a server's political economy. */
export type ServerMeasurement = Readonly<{
  guildId: string;
  capital: readonly CapitalReading[];
  criteria: readonly CriterionReading[];
  /** 0..1 — how much of the server's value is trapped/extractive vs durable. */
  enclosure: number;
  /** 0..1 — switching-cost / dependency-capital intensity. */
  dependency: number;
  /** buried knowledge that should be rescued to durable form. */
  candidates: readonly KnowledgeCandidate[];
  /** one-line legible verdict for the community. */
  verdict: string;
}>;

const clamp01 = (n: number): number => (n < 0 ? 0 : n > 1 ? 1 : n);
const KNOWLEDGE_RE = /\b(rule|faq|guide|onboard|welcome|info|doc|wiki|resource|announce|pin|decision|protocol|how[- ]?to)\b/i;
const MOD_RE = /\b(mod|admin|staff|log|report|ban|appeal|ticket|warn)\b/i;

/** True when a channel name/topic reads as knowledge-bearing (archival capital). */
export function isKnowledgeChannel(channel: ChannelObservation): boolean {
  return KNOWLEDGE_RE.test(channel.name) || (channel.topic !== null && KNOWLEDGE_RE.test(channel.topic));
}

function reading(form: CapitalForm, score: number, evidence: string): CapitalReading {
  const s = clamp01(score);
  // A durable form present → witnessed potential; an extractive form present is a
  // held contradiction (it is value AND capture) → ⊤; absence → ⊥.
  const witness = mark({ capital: form.key, score: Math.round(s * 100) / 100 });
  const charge: ChargeCarrier =
    s < 0.15 ? bottom
      : form.durable ? witnessedPotential(witness)
        : joinKnowledge(witnessedPotential(witness), negate(witnessedPotential(witness)));
  return { form: form.key, label: form.label, durable: form.durable, score: s, charge, evidence };
}

/**
 * Project a ServerObservation into per-form capital readings. The scores are
 * documented proxies (capital.md is explicit that much here "requires
 * verification"); their job is to make the political economy legible, not exact.
 */
export function measureCapitalForms(obs: ServerObservation): readonly CapitalReading[] {
  const channels = obs.channels;
  const totalMessages = channels.reduce((n, c) => n + c.messageCount, 0);
  const knowledgeChannels = channels.filter(isKnowledgeChannel);
  const modChannels = channels.filter((c) => MOD_RE.test(c.name));
  const totalPins = channels.reduce((n, c) => n + c.pinnedCount, 0);
  const humanAuthors = channels.reduce((n, c) => n + c.humanAuthors, 0);
  const botAuthors = channels.reduce((n, c) => n + c.botAuthors, 0);
  const channelCount = channels.length;

  const by = (key: string): CapitalForm => CAPITAL_FORMS.find((f) => f.key === key)!;
  const sat = (n: number, k: number): number => 1 - Math.exp(-n / k); // saturating presence

  return Object.freeze([
    reading(by("financial"), 0, "not observable from a guild read"),
    reading(by("platform"), 1, "the guild runs entirely on Discord-owned infrastructure"),
    reading(by("infrastructure"), 1, "all text/voice/storage is Discord's"),
    reading(by("network"), sat(humanAuthors, 25), `${humanAuthors} distinct human voices observed`),
    reading(by("social"), sat(humanAuthors, 20), "trust/regularity proxied by recurring human participation"),
    reading(by("affective"), sat(totalMessages, 200), "belonging proxied by message volume"),
    reading(by("attention"), sat(channelCount, 12), `${channelCount} attention surfaces (channels)`),
    reading(by("reputational"), sat(obs.roleNames.length, 8), `${obs.roleNames.length} roles encode status`),
    reading(by("data"), sat(obs.webhookCount + botAuthors, 3), `${obs.webhookCount} webhooks / ${botAuthors} bot authors form secondary data economies`),
    reading(by("moderation"), sat(modChannels.length * 4 + obs.roleNames.filter((r) => MOD_RE.test(r)).length, 4), `${modChannels.length} moderation channels`),
    reading(by("organizational"), sat(knowledgeChannels.length * 3, 6), `${knowledgeChannels.length} organizational/knowledge channels`),
    reading(by("community"), sat(humanAuthors, 15), "collective capacity proxied by active human breadth"),
    reading(by("symbolic"), sat(obs.roleNames.length, 10), "server identity in roles/emoji"),
    reading(by("technical"), sat(obs.webhookCount + botAuthors, 2), `${obs.webhookCount + botAuthors} bot/webhook integrations`),
    reading(by("archival"), sat(totalPins + knowledgeChannels.length * 5 + obs.candidates.length, 10), `${totalPins} pins, ${obs.candidates.length} buried-knowledge candidates`),
    reading(by("dependency"), sat(channelCount + obs.roleNames.length + obs.webhookCount * 2, 20), "switching costs: channels + roles + bot routines"),
  ]);
}

function criterion(c: EvaluationCriterion, status: CriterionStatus, note: string): CriterionReading {
  const witness = mark({ criterion: c.key, status });
  const charge: ChargeCarrier =
    status === "strong" ? witnessedPotential(witness)
      : status === "absent" ? negate(witnessedPotential(witness))
        : status === "contested" ? joinKnowledge(witnessedPotential(witness), negate(witnessedPotential(witness)))
          : bottom;
  return { criterion: c.key, question: c.question, status, charge, note };
}

/**
 * Answer the §13 evaluation framework from the observation. The enclosure-facing
 * criteria (exportability, resistance-to-enclosure, durable-knowledge, open-web
 * relation, platform-dependency) are the ones the agents are charged to improve;
 * they read WEAK/ABSENT whenever knowledge sits trapped with no durable copy.
 */
export function evaluateServer(obs: ServerObservation, exportedCount: number): readonly CriterionReading[] {
  const channels = obs.channels;
  const knowledgeChannels = channels.filter(isKnowledgeChannel);
  const buried = obs.candidates.length;
  const rescued = exportedCount;
  const find = (k: string): EvaluationCriterion => EVALUATION_CRITERIA.find((c) => c.key === k)!;

  const durableShare = buried + rescued === 0 ? 0 : rescued / (buried + rescued);
  const exportStatus: CriterionStatus = buried === 0 && rescued === 0 ? "absent" : durableShare >= 0.6 ? "strong" : durableShare > 0 ? "weak" : "absent";

  return Object.freeze([
    criterion(find("value-produced"), channels.length > 0 ? "strong" : "absent", `${channels.length} channels of activity`),
    criterion(find("value-captured"), "contested", "Discord captures platform/dependency capital; members produce social/affective/community capital"),
    criterion(find("labor-burden"), knowledgeChannels.length > 0 ? "weak" : "absent", "unpaid admin/mod/onboarding labor is largely invisible to a read"),
    criterion(find("moderator-sustainability"), "weak", "moderator rest/rotation/pay is not observable — assume unprotected until shown otherwise"),
    criterion(find("affective-health"), "weak", "belonging-without-guilt cannot be read from structure; ask the community"),
    criterion(find("community-autonomy"), "weak", "decision/appeal/replace-leader rights not encoded in channels"),
    criterion(find("platform-dependency"), "absent", "everything breaks if Discord does — no observed redundancy"),
    criterion(find("exportability"), exportStatus, `${rescued}/${buried + rescued} buried items rescued to durable form`),
    criterion(find("governance-legitimacy"), "weak", "rule-writing/enforcement-review process not legible — keep human"),
    criterion(find("privacy"), "weak", `${obs.webhookCount} webhooks/bots create secondary data economies`),
    criterion(find("safety"), channels.some((c) => MOD_RE.test(c.name)) ? "weak" : "absent", "moderation channels present but escalation capacity unknown"),
    criterion(find("monetization-ethics"), "weak", "payment transparency / free essentials not observable"),
    criterion(find("resistance-to-enclosure"), rescued > 0 ? "weak" : "absent", rescued > 0 ? "a durable export now exists outside Discord" : "no backup outside Discord observed"),
    criterion(find("mutual-aid-capacity"), "weak", "help-coordination without exposing the vulnerable is a human judgment"),
    criterion(find("durable-knowledge"), exportStatus, `${buried} knowledge items still buried in chat`),
    criterion(find("open-web-relation"), rescued > 0 ? "weak" : "absent", rescued > 0 ? "now supplements the open web" : "Discord currently replaces, not supplements, public infrastructure"),
  ]);
}

/** The composite enclosure index: share of a server's present capital that is
 *  platform-trapped/extractive rather than community-durable (0..1). */
export function enclosureIndex(capital: readonly CapitalReading[]): number {
  const present = capital.filter((c) => c.score >= 0.15);
  if (present.length === 0) return 0;
  const trapped = present.filter((c) => !c.durable).reduce((s, c) => s + c.score, 0);
  const all = present.reduce((s, c) => s + c.score, 0);
  return clamp01(all === 0 ? 0 : trapped / all);
}

/** Settle the full measurement and a one-line verdict for the community. */
export function settleMeasurement(obs: ServerObservation, exportedCount = 0): ServerMeasurement {
  const capital = measureCapitalForms(obs);
  const criteria = evaluateServer(obs, exportedCount);
  const enclosure = enclosureIndex(capital);
  const dependency = capital.find((c) => c.form === "dependency")?.score ?? 0;
  const archival = capital.find((c) => c.form === "archival")?.score ?? 0;
  const verdict =
    `${Math.round(enclosure * 100)}% of observed capital is platform-trapped; ` +
    `dependency ${Math.round(dependency * 100)}%, archival ${Math.round(archival * 100)}% ` +
    `with ${obs.candidates.length} knowledge item(s) still trapped in chat — ` +
    (obs.candidates.length > 0 ? "rescue them to durable form to lower enclosure." : "low buried-knowledge debt.");
  return Object.freeze({ guildId: obs.guildId, capital, criteria, enclosure, dependency, candidates: obs.candidates, verdict });
}

/** Classify a free-text knowledge candidate by ARCHIVE_ELSEWHERE kind, or null. */
export function classifyKnowledge(text: string): string | null {
  const t = text.toLowerCase();
  if (/\brule|guideline|code of conduct\b/.test(t)) return "rules";
  if (/\bwelcome|onboard|getting started|start here\b/.test(t)) return "onboarding guides";
  if (/\bfaq|frequently asked|q&a\b/.test(t)) return "public FAQs";
  if (/\bdecision|we (decided|agreed)|vote (passed|result)\b/.test(t)) return "decisions";
  if (/\bprotocol|in (an )?emergency|if .* happens\b/.test(t)) return "emergency protocols";
  if (/\bhistory|founded|origin|timeline\b/.test(t)) return "community histories";
  if (/```|http(s)?:\/\/.*\.(md|txt|json|ts|mts|py)\b/.test(text)) return "code";
  if (/\bhow to|guide|tutorial|docs?\b/.test(t)) return "documentation";
  return null;
}
