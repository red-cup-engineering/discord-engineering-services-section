/**
 * policy — the automate-versus-keep-human boundary, enforced.
 *
 * capital.md §12 is explicit about what an agent may automate and what must stay
 * human-led:
 *
 *   Automate: spam filtering, basic role assignment, reminders, event
 *             scheduling, FAQ retrieval, low-stakes onboarding.
 *   Keep human: conflict mediation, trauma response, care, political judgment,
 *               ban appeals, restorative processes, crisis prioritization,
 *               governance legitimacy.
 *
 * This module maps each operation to that boundary. The human-reserved tools —
 * member sanctions, message purges, and structural destruction that bears on
 * governance, conflict, or community memory — are not executed autonomously.
 * Under the default `enforce` gate the executor turns such a call into a
 * RECOMMENDATION to the human moderators instead of an action: the agent's
 * judgment is surfaced, never imposed. This is the corpus's line between an agent
 * that de-encloses and a bot that governs people.
 */

/** Whether a tool may be run autonomously or must be left to humans. */
export type PolicyClass = "automate" | "human-only";

/** How the human boundary is enforced. */
export type GateMode = "enforce" | "advise" | "off";

/** Tools reserved to humans, each tagged with the §12 concern it touches. */
export const HUMAN_ONLY_TOOLS: Readonly<Record<string, string>> = Object.freeze({
  kick_member: "conflict mediation / governance legitimacy",
  ban_member: "ban appeals / governance legitimacy",
  timeout_member: "conflict mediation / restorative processes",
  bulk_delete: "crisis prioritization / moderation judgment",
  delete_role: "governance legitimacy (changing the power topology)",
  delete_channel: "governance legitimacy / destroying community memory",
});

/** The §12 classification of a tool. */
export type ToolPolicy = Readonly<{
  tool: string;
  class: PolicyClass;
  /** the human concern at stake, when human-only. */
  concern?: string;
}>;

/** Classify a tool against the §12 boundary. */
export function toolPolicy(toolName: string): ToolPolicy {
  const concern = HUMAN_ONLY_TOOLS[toolName];
  return concern === undefined
    ? { tool: toolName, class: "automate" }
    : { tool: toolName, class: "human-only", concern };
}

/** True when a tool must be left to humans. */
export function isHumanOnly(toolName: string): boolean {
  return toolName in HUMAN_ONLY_TOOLS;
}

/** A recommendation an agent makes to the human moderators in lieu of acting. */
export type Recommendation = Readonly<{
  tool: string;
  concern: string;
  arguments: unknown;
  reason: string;
}>;

/** Build the recommendation that replaces a blocked human-only action. */
export function recommendationFor(toolName: string, args: unknown): Recommendation {
  const concern = HUMAN_ONLY_TOOLS[toolName] ?? "human judgment";
  return {
    tool: toolName,
    concern,
    arguments: args,
    reason:
      `${toolName} touches ${concern}, which capital.md §12 reserves for humans. ` +
      `Recorded as a recommendation for the moderators rather than executed.`,
  };
}
