/**
 * loop — the tool-executing agentic run, the core of "agentically operate a
 * Discord server".
 *
 * Given an OpenaiAgentInfer (any OpenAI-compatible endpoint, from
 * @emsenn/organizing-with-openai-agents) and a DiscordTransport, this drives the
 * multi-step loop the openai-agents `runChat` does NOT: infer with the Discord
 * tool vocabulary, execute the calls the model emits against the guild, fold the
 * observations back into the conversation, and repeat until the agent yields
 * (`done`), runs out of steps, or hits a contested tool. The whole thing settles
 * into the @emsenn/organizing-with-llm-agents/running AgentRun carrier, so a
 * Discord run recalls and classifies by the same law as a coding run.
 *
 * Tool results re-enter the conversation as a plain observation message rather
 * than wire `tool` messages, so the loop is endpoint-agnostic: it works the same
 * on the NVIDIA / Groq / Cerebras llama clouds as on OpenAI, with no dependence
 * on a provider echoing assistant tool-call ids back.
 */
import {
  assistant,
  user,
  inferenceCostEvent,
  type CostEvent,
} from "@emsenn/organizing-with-llm-agents/algebra";
import {
  appendTurn,
  classifyRun,
  emptyRun,
  settleRun,
  type AgentRun,
  type LoopStop,
  type RunClassification,
  type ToolRun,
  type Turn,
} from "@emsenn/organizing-with-llm-agents/running";
import type { OpenaiAgentInfer } from "@emsenn/organizing-with-openai-agents";
import type { CostRates } from "@emsenn/organizing-with-openai-agents/run";
import type { UtteranceCarrier } from "@emsenn/relating";
import type { DiscordTransport } from "./transport.mjs";
import { ALL_CAPABILITIES, toolsFor, type Capability } from "./operations.mjs";
import { discordExecutor } from "./dispatch.mjs";
import type { GateMode } from "./policy.mjs";
import type { MembershipService } from "./membership.mjs";

/** A per-step report, for live progress. */
export type StepReport = Readonly<{
  index: number;
  assistantText: string;
  toolRuns: readonly ToolRun[];
}>;

/** Options for one Discord agentic run. */
export type DiscordOrganizingOptions = Readonly<{
  /** Run id and agent instance id (its openai-agent / discord-organizer term). */
  id: string;
  /** The guild the agent operates. */
  guildId: string;
  /** The task this cycle: the server's goal, or the event to react to. */
  goal: string;
  /** System prompt establishing the agent's standing role and constraints. */
  system?: string;
  /** Model id; defaults to the bound endpoint's default. */
  model?: string;
  /** Granted capabilities — the "appropriate permissions". Default: full autonomy. */
  capabilities?: readonly Capability[];
  /** Max inference steps before the run is obstructed (default 12). */
  maxSteps?: number;
  /** ISO instant to stamp turns/cost with; defaults to the live clock per step. */
  now?: string;
  /** Cost rates for the cost events. */
  cost?: CostRates;
  /** Data-mount root for measurement/rescue persistence; defaults to <cwd>/data. */
  root?: string;
  /** The automate/keep-human boundary mode (capital.md §12); default "enforce". */
  gate?: GateMode;
  /** Optional membership service backing membership checkout tools. */
  membership?: MembershipService;
  /** Optional admin channel where human-only recommendations are posted. */
  adminChannelId?: string;
  /** Optional Discord user id to mention in the admin channel. */
  adminUserId?: string;
  /** Called after each step settles, for live progress. */
  onStep?: (report: StepReport) => void;
}>;

/** The settled outcome of one Discord agentic run. */
export type DiscordOrganizingResult = Readonly<{
  run: AgentRun;
  classification: RunClassification;
  stop: LoopStop;
  steps: number;
  /** The topology delta: every created/within/tends/posts-as edge the run made. */
  facts: readonly UtteranceCarrier[];
  /** The agent's `done` summary, or its final text when it stopped without tools. */
  summary: string | null;
}>;

const DEFAULT_SYSTEM =
  "You operate a Discord server through the provided tools, in service of the " +
  "community that lives there — not the platform. Your standing job is to make the " +
  "server's political economy legible and to REDUCE its enclosure: measure_server to " +
  "see who produces value and who captures it, rescue_knowledge to move buried rules, " +
  "FAQs, decisions, and histories out of Discord's weak archive into durable form the " +
  "community owns, and surface_economy to show members what you found. Act on the goal " +
  "autonomously — send messages, create channels/roles/threads/personas, schedule, " +
  "answer FAQs, ease onboarding — but NEVER farm engagement or deepen dependency, and " +
  "NEVER take on what people must keep: conflict mediation, care, ban appeals, crisis " +
  "decisions, or governance. For those, use recommend_to_moderators. Take real actions " +
  "with tools rather than describing them. When this cycle's work is done, call `done`.";

function renderObservations(toolRuns: readonly ToolRun[]): string {
  const lines = toolRuns.map((tr) => {
    const head = `${tr.call.name} → ${tr.status}`;
    const detail = tr.status === "ok"
      ? (tr.output === undefined ? "" : ` ${JSON.stringify(tr.output)}`)
      : ` ${tr.reason ?? ""}`;
    return `- ${head}${detail}`;
  });
  return `Tool results:\n${lines.join("\n")}`;
}

/**
 * Drive the agentic loop until the agent yields, runs out of steps, or holds a
 * contested tool. Returns the settled run, its classification, the topology delta,
 * and the agent's summary.
 */
export async function runDiscordOrganizer(
  infer: OpenaiAgentInfer,
  transport: DiscordTransport,
  options: DiscordOrganizingOptions,
): Promise<DiscordOrganizingResult> {
  const tools = toolsFor(options.capabilities ?? ALL_CAPABILITIES);
  const executor = discordExecutor(transport, options.id, options.guildId, {
    ...(options.root === undefined ? {} : { root: options.root }),
    ...(options.gate === undefined ? {} : { gate: options.gate }),
    ...(options.membership === undefined ? {} : { membership: options.membership }),
    ...(options.adminChannelId === undefined ? {} : { adminChannelId: options.adminChannelId }),
    ...(options.adminUserId === undefined ? {} : { adminUserId: options.adminUserId }),
  });
  const system = options.system ?? DEFAULT_SYSTEM;
  const maxSteps = options.maxSteps ?? 12;

  let run = emptyRun(options.id, [user(options.goal)]);
  const facts: UtteranceCarrier[] = [];
  let summary: string | null = null;
  let stop: LoopStop = "max-steps";

  for (let i = 0; i < maxSteps; i++) {
    const now = options.now ?? new Date().toISOString();
    const result = await infer({
      messages: run.conversation,
      system,
      tools,
      ...(options.model === undefined ? {} : { model: options.model }),
    });
    const cost: CostEvent = inferenceCostEvent(result, {
      operation: "chatting",
      transactionTime: now,
      ...(options.cost?.dollarsPerMillionInputTokens === undefined ? {} : { dollarsPerMillionInputTokens: options.cost.dollarsPerMillionInputTokens }),
      ...(options.cost?.dollarsPerMillionOutputTokens === undefined ? {} : { dollarsPerMillionOutputTokens: options.cost.dollarsPerMillionOutputTokens }),
      ...(options.cost?.charsPerToken === undefined ? {} : { charsPerToken: options.cost.charsPerToken }),
    });
    const calls = result.toolCalls ?? [];

    if (calls.length === 0) {
      const message = assistant(result.text);
      run = appendTurn(run, { index: run.turns.length, assistant: message, toolCalls: [], toolRuns: [], cost }, [message]);
      stop = "final-answer";
      summary = summary ?? (result.text.length > 0 ? result.text : null);
      options.onStep?.({ index: i, assistantText: result.text, toolRuns: [] });
      break;
    }

    const outcomes = [];
    for (const call of calls) outcomes.push(await executor.execute(call));
    const toolRuns = outcomes.map((o) => o.toolRun);
    for (const outcome of outcomes) facts.push(...outcome.facts);

    const assistantText = result.text.length > 0
      ? result.text
      : `(invoking ${calls.map((c) => c.name).join(", ")})`;
    const assistantMessage = assistant(assistantText);
    const observation = user(renderObservations(toolRuns));
    const turn: Turn = { index: run.turns.length, assistant: assistantMessage, toolCalls: calls, toolRuns, cost };
    run = appendTurn(run, turn, [assistantMessage, observation]);
    options.onStep?.({ index: i, assistantText, toolRuns });

    const doneOutcome = outcomes.find((o) => o.done);
    if (doneOutcome !== undefined) {
      summary = doneOutcome.doneSummary ?? null;
      stop = "final-answer";
      break;
    }
    if (toolRuns.some((tr) => tr.status === "contested")) {
      stop = "contested-tool";
      break;
    }
  }

  run = settleRun(run, stop, summary);
  return Object.freeze({
    run,
    classification: classifyRun(run),
    stop,
    steps: run.turns.length,
    facts: Object.freeze(facts),
    summary,
  });
}
