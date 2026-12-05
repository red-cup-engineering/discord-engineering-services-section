/**
 * context — a server context suit: the principled way to ground the agent each
 * pulse, modelled on the 561 Group Operations Manifold's context-suit
 * (sites/ops.561.group/src/operating/contextualizing) rather than a dump of
 * recent log lines.
 *
 * The manifold's lesson: grounding is a BUDGET-BOUNDED, RELEVANCE-RANKED, TIERED
 * assembly with provenance and explicit omission, not a transcript. The tiers it
 * uses are reused verbatim here:
 *
 *   sense                    — live perception (this pulse's measurement, the open
 *                              questions in the channel right now)
 *   rememberContexted-sense  — recalled durable memory, settled not raw: the
 *                              @emsenn/organizing-with-agents settleFindings state
 *                              of this server's subjects, ranked by relevance to
 *                              the incoming message
 *   learning                 — consolidated lessons (the inward dreamFindings
 *                              regime over the server's findings)
 *
 * Sources are ranked by tier weight × relevance to the message, accumulated until
 * the token budget is spent, and whatever does not fit is reported as omitted —
 * so the agent answers from settled memory, under a budget, never blind and never
 * flooded. Built only on upstream primitives; it never imports the manifold.
 */
import { readLog, dataMountRoot, type JsonValue } from "@emsenn/organizing-with-agents/mount";
import {
  dreamFindings,
  findingFromLogEntry,
  settleFindings,
  type Finding,
  type SettledFindingsState,
} from "@emsenn/organizing-with-agents/session";

/** The grounding tiers, identical to the manifold's context-admission tiers. */
export type ContextTier = "sense" | "rememberContexted-sense" | "learning";

/** One admitted (or omitted) context source. */
export type ContextSource = Readonly<{
  tier: ContextTier;
  /** 0..100 admission weight (tier base × relevance), as the manifold uses. */
  weight: number;
  /** where it came from, for provenance. */
  uri: string;
  /** the grounding text the agent reads. */
  text: string;
  /** rough token cost (chars / 4). */
  tokens: number;
}>;

/** A settled server context suit for one pulse. */
export type ServerContextSuit = Readonly<{
  kind: "discord.server.context-suit";
  guildId: string;
  intent: string;
  budget: number;
  admitted: readonly ContextSource[];
  omitted: readonly ContextSource[];
  provenance: readonly string[];
  tokenEstimate: number;
}>;

const TIER_BASE: Readonly<Record<ContextTier, number>> = Object.freeze({
  sense: 90,
  "rememberContexted-sense": 70,
  learning: 55,
});

const STOP = new Set(["the", "a", "an", "to", "of", "in", "on", "and", "or", "is", "are", "for", "you", "i", "it", "this", "that", "with", "how", "do", "what", "where", "when", "why", "can", "my", "we"]);
function terms(text: string): Set<string> {
  return new Set(text.toLowerCase().replace(/[^a-z0-9\s]/g, " ").split(/\s+/).filter((w) => w.length > 2 && !STOP.has(w)));
}
/** Relevance of a candidate's text to the intent: term overlap, 0..1. */
function relevance(intent: Set<string>, text: string): number {
  if (intent.size === 0) return 0.5;
  const t = terms(text);
  let hits = 0;
  for (const w of intent) if (t.has(w)) hits++;
  return hits / intent.size;
}
function estTokens(text: string): number {
  return Math.ceil(text.length / 4);
}
function field(entry: JsonValue, key: string): string {
  const v = entry !== null && typeof entry === "object" && !Array.isArray(entry) ? (entry as Record<string, JsonValue>)[key] : undefined;
  return typeof v === "string" ? v : "";
}

function source(tier: ContextTier, uri: string, text: string, intentTerms: Set<string>): ContextSource {
  // weight = tier base scaled by relevance (manifold: weight ranks admission).
  const rel = relevance(intentTerms, text);
  const weight = Math.round(TIER_BASE[tier] * (0.4 + 0.6 * rel));
  return Object.freeze({ tier, weight, uri, text, tokens: estTokens(text) });
}

/** Inputs for projecting a server context suit. */
export type ProjectContextParams = Readonly<{
  root: string;
  namespace: string;
  guildId: string;
  /** the incoming message / event — what relevance is judged against. */
  intent: string;
  /** token budget for the suit (default 1200). */
  budget?: number;
  /** a fresh political-economy verdict to admit as live perception, if measured. */
  perceptionVerdict?: string;
  /** open questions seen in the channel right now, as live perception. */
  openQuestions?: readonly string[];
}>;

/**
 * Project a budget-bounded, relevance-ranked, tiered context suit for a pulse.
 * Reads the server's findings from the mount, settles them (not raw lines),
 * consolidates them by the inward dream regime, ranks every candidate against the
 * incoming message, and admits sources by descending weight until the budget is
 * spent. The rest is reported as omitted.
 */
export async function projectServerContext(params: ProjectContextParams): Promise<ServerContextSuit> {
  const budget = params.budget ?? 1200;
  const intentTerms = terms(params.intent);
  const mount = dataMountRoot({ root: params.root });
  const log = await readLog(mount, params.namespace);
  const mine = log.filter((e) => field(e, "guild") === params.guildId);

  const candidates: ContextSource[] = [];
  const provenance: string[] = [];

  // sense — live perception of this pulse.
  if (params.perceptionVerdict !== undefined && params.perceptionVerdict.length > 0) {
    candidates.push(source("sense", "perception/measurement", `Political economy now: ${params.perceptionVerdict}`, intentTerms));
  }
  for (const q of params.openQuestions ?? []) {
    candidates.push(source("sense", "perception/open-question", `Open question in the channel: ${q}`, intentTerms));
  }

  // rememberContexted-sense — settled memory (not raw lines).
  const findings: Finding[] = mine.map(findingFromLogEntry).filter((f): f is Finding => f !== null);
  const state: SettledFindingsState = settleFindings(findings);
  for (const subject of state.subjects) {
    const preds = subject.predicates.map((p) => `${p.predicate}=${p.charge}`).join(", ");
    candidates.push(source(
      "rememberContexted-sense",
      `memory/${subject.subject.join("/")}`,
      `Settled memory — ${subject.subject.join(" / ")} is ${subject.status}${preds ? ` (${preds})` : ""}.`,
      intentTerms,
    ));
  }
  // recent things people said + what the agent did (conversational memory, ranked).
  const dialogue = mine.filter((e) => {
    const k = field(e, "kind");
    return (
      ((k === "event" || k === "discord-message") && field(e, "content").length > 0) ||
      (k === "run" && field(e, "summary").length > 0)
    );
  });
  for (const e of dialogue.slice(-30)) {
    const text = field(e, "kind") === "run"
      ? `Earlier you: ${field(e, "summary")}`
      : `Earlier ${field(e, "actor") || "someone"}: ${field(e, "content")}`;
    candidates.push(source("rememberContexted-sense", "memory/dialogue", text, intentTerms));
  }

  // learning — inward consolidation of the findings (the dream regime).
  if (findings.length > 0) {
    const dream = dreamFindings(findings);
    if (dream.observations.length > 0) {
      candidates.push(source("learning", "learning/inward-dream", `Consolidated lesson (${dream.regime}): ${dream.observations.length} settled observation(s) across ${state.subjects.length} subject(s).`, intentTerms));
    }
  }
  for (const e of mine.filter((e) => field(e, "kind") === "dream").slice(-3)) {
    const text = field(e, "text");
    if (text.length > 0) candidates.push(source("learning", "learning/dream", `Lesson: ${text}`, intentTerms));
  }

  // admit by descending weight until the budget is spent.
  const ranked = [...candidates].sort((a, b) => b.weight - a.weight || a.uri.localeCompare(b.uri));
  const admitted: ContextSource[] = [];
  const omitted: ContextSource[] = [];
  let spent = 0;
  for (const c of ranked) {
    if (spent + c.tokens <= budget) {
      admitted.push(c);
      spent += c.tokens;
      if (!provenance.includes(c.uri.split("/")[0]!)) provenance.push(c.uri.split("/")[0]!);
    } else {
      omitted.push(c);
    }
  }

  return Object.freeze({
    kind: "discord.server.context-suit" as const,
    guildId: params.guildId,
    intent: params.intent,
    budget,
    admitted: Object.freeze(admitted),
    omitted: Object.freeze(omitted),
    provenance: Object.freeze(provenance),
    tokenEstimate: spent,
  });
}

/** Render a suit as the grounding block injected into the agent's system prompt
 *  — the same shape the manifold injects: tiered, with an omission note. */
export function renderServerContext(suit: ServerContextSuit): string {
  if (suit.admitted.length === 0) return "";
  const byTier = (tier: ContextTier): readonly ContextSource[] => suit.admitted.filter((s) => s.tier === tier);
  const lines: string[] = ["What you know about this server (grounding — settled, budget-bounded):"];
  const sense = byTier("sense");
  const memory = byTier("rememberContexted-sense");
  const learning = byTier("learning");
  if (sense.length > 0) {
    lines.push("Perceiving now:");
    for (const s of sense) lines.push(`- ${s.text}`);
  }
  if (memory.length > 0) {
    lines.push("Remembering:");
    for (const s of memory) lines.push(`- ${s.text}`);
  }
  if (learning.length > 0) {
    lines.push("Learned:");
    for (const s of learning) lines.push(`- ${s.text}`);
  }
  if (suit.omitted.length > 0) {
    lines.push(`(${suit.omitted.length} lower-relevance memor${suit.omitted.length === 1 ? "y" : "ies"} omitted under the ${suit.budget}-token budget.)`);
  }
  return lines.join("\n");
}
