/**
 * @emsenn/organizing-with-discord - agentic operation of a Discord server by any
 * OpenAI-compatible endpoint.
 *
 * Builds directly on @emsenn/organizing-with-openai-agents: any endpoint that
 * package can drive (openai, the in-environment NVIDIA / Groq / Cerebras clouds,
 * or a custom EndpointSpec) can here operate a Discord guild on its own. The
 * layers:
 *
 *   holography — the bot token projected as presence, never value (the only
 *                reader of the secret, with ./transport and ./gateway)
 *   transport  — the thin Discord REST binding, plus an in-memory guild for
 *                token-free dry runs and tests (the capability surface)
 *   gateway    — the thin Discord Gateway v10 receive side (live events)
 *   operations — the Discord operation vocabulary as agent tool definitions,
 *                gated by the capability ("appropriate permissions") each needs
 *   dispatch   — execute one tool call against the transport, settling it into a
 *                running ToolRun and emitting the topology it grew
 *   topology   — guilds, channels, roles, and webhook personas as @emsenn/relating
 *                meme carriers, mounted with the agent that operates them
 *   loop       — the tool-executing agentic run: infer → act → observe → repeat,
 *                settling into the shared AgentRun carrier
 *   tending    — the autonomous pulse: one agentic run per received message, the
 *                run's findings and topology folded onto the shared data mount;
 *                tendGuild runs a guild autonomously until closed
 *
 * Strictly downstream of organizing-with-openai-agents; it never imports the ops
 * manifold. The `discord-organizer` and `discord-organizer-ops` bins are its package-bin surface.
 */
export * from "./holography.mjs";
export * from "./messages.mjs";
export * from "./transport.mjs";
export * from "./gateway.mjs";
export * from "./algebra/index.mjs";
export * from "./operations.mjs";
export * from "./context.mjs";
export * from "./capital.mjs";
export * from "./witnessing.mjs";
export * from "./enclosure.mjs";
export * from "./policy.mjs";
export * from "./dispatch.mjs";
export * from "./topology.mjs";
export * from "./loop.mjs";
export * from "./tending.mjs";
export * from "./orchestration.mjs";
export * from "./membership.mjs";
