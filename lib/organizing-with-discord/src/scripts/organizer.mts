#!/usr/bin/env node
/**
 * discord-organizer — drive an OpenAI-compatible endpoint to operate a Discord guild.
 *
 *   discord-organizer tools                       list the operation vocabulary
 *   discord-organizer run   --guild G --goal "…"  one agentic run against the guild
 *   discord-organizer run   --dry   --goal "…"    same, against an in-memory guild
 *                                             (no token, no network) — prints what
 *                                             the agent did to the model guild
 *   discord-organizer tend  --guild G --charter … connect the gateway and operate the
 *                                             guild autonomously until killed
 *
 * Common flags: --endpoint <id> --model <m> --max-steps N --capabilities a,b,c
 * The endpoint defaults to the first whose key is present (NVIDIA / Groq /
 * Cerebras / OpenAI). This is a side-effecting boundary; the library stays pure of it.
 */
import process from "node:process";
import {
  defaultModelFor,
  firstAvailableEndpoint,
  openaiAgentInfer,
  resolveEndpoint,
} from "@emsenn/organizing-with-openai-agents";
import { runDiscordOrganizer } from "../loop.mjs";
import { ALL_CAPABILITIES, OPERATIONS, type Capability } from "../operations.mjs";
import { discordRestTransport, inMemoryGuild, type DiscordTransport, type InMemoryHandle } from "../transport.mjs";
import { tendGuild } from "../tending.mjs";
import { botTokenProjection } from "../holography.mjs";
import { witnessServer } from "../witnessing.mjs";
import { countDurableExports, rescueAll } from "../enclosure.mjs";

const VALUE = new Set(["--guild", "--goal", "--charter", "--endpoint", "--model", "--max-steps", "--capabilities", "--system", "--root"]);
const BOOL = new Set(["--dry", "--json", "--rescue", "--help", "-h"]);

function usage(code: number): never {
  process.stderr.write(
    "usage:\n" +
    "  discord-organizer tools\n" +
    "  discord-organizer run     --guild G --goal \"…\" [--endpoint id] [--model m] [--max-steps N] [--capabilities a,b]\n" +
    "  discord-organizer run     --dry --goal \"…\"   [--endpoint id] [--model m]\n" +
    "  discord-organizer measure --guild G [--rescue] [--root dir] [--json]\n" +
    "  discord-organizer measure --dry [--rescue]   (measure an in-memory sample guild)\n" +
    "  discord-organizer tend    --guild G --charter \"…\" [--endpoint id] [--model m]\n",
  );
  process.exit(code);
}

/** A seeded in-memory guild with buried knowledge, for `--dry` measurement. */
function sampleGuild(): InMemoryHandle {
  const handle = inMemoryGuild({
    guild: { id: "guild-0", name: "sample community", memberCount: 320 },
    channels: [
      { name: "welcome", topic: "start here" }, { name: "rules" }, { name: "faq" },
      { name: "general" }, { name: "off-topic" }, { name: "mod-log" }, { name: "announcements" },
    ],
    roles: [{ name: "@everyone" }, { name: "member" }, { name: "moderator" }, { name: "booster" }],
  });
  return handle;
}

async function seedBuriedKnowledge(handle: InMemoryHandle): Promise<void> {
  const channels = await handle.transport.listChannels("guild-0");
  const rules = channels.find((c) => c.name === "rules");
  const faq = channels.find((c) => c.name === "faq");
  if (rules !== undefined) {
    const m = await handle.transport.createMessage(rules.id, "Server rules: 1) Be kind. 2) No spam. 3) Keep it on-topic. This is our code of conduct.");
    await handle.transport.pinMessage(rules.id, m.id);
  }
  if (faq !== undefined) {
    const m = await handle.transport.createMessage(faq.id, "FAQ: How do I get the member role? React in #welcome. Frequently asked: where are the docs? See the wiki.");
    await handle.transport.pinMessage(faq.id, m.id);
  }
}

function parse(argv: readonly string[]): { command: string; options: Record<string, string>; bools: Set<string> } {
  const [command, ...rest] = argv;
  const options: Record<string, string> = {};
  const bools = new Set<string>();
  for (let i = 0; i < rest.length; i++) {
    const arg = rest[i]!;
    if (BOOL.has(arg)) { bools.add(arg); continue; }
    if (VALUE.has(arg)) {
      const value = rest[++i];
      if (value === undefined) { process.stderr.write(`flag ${arg} needs a value\n`); usage(2); }
      options[arg] = value; continue;
    }
    process.stderr.write(`unknown argument: ${arg}\n`); usage(2);
  }
  return { command: command ?? "", options, bools };
}

function capabilitiesOf(value: string | undefined): readonly Capability[] {
  if (value === undefined) return ALL_CAPABILITIES;
  const known = new Set<string>(ALL_CAPABILITIES);
  return value.split(",").map((s) => s.trim()).filter((s) => known.has(s)) as readonly Capability[];
}

function resolveInfer(endpointId: string | undefined) {
  const id = endpointId ?? firstAvailableEndpoint()?.endpoint;
  if (id === undefined) {
    process.stderr.write("discord-organizer: no endpoint key present (set NVIDIA_API_KEY / GROQ_API_KEY / CEREBRAS_API_KEY / OPENAI_API_KEY or pass --endpoint)\n");
    process.exit(1);
  }
  const endpoint = resolveEndpoint(id);
  return { endpoint, infer: openaiAgentInfer(endpoint), model: defaultModelFor(endpoint) };
}

function cmdTools(): number {
  process.stdout.write("discord operation vocabulary:\n");
  for (const op of OPERATIONS) {
    process.stdout.write(`  ${op.name.padEnd(16)} [${op.capability}]${op.readOnly ? " (read)" : ""}  ${op.tool.description ?? ""}\n`);
  }
  return 0;
}

async function cmdRun(options: Record<string, string>, bools: Set<string>): Promise<number> {
  const goal = options["--goal"];
  if (goal === undefined) { process.stderr.write("discord-organizer run: --goal is required\n"); return 2; }
  const dry = bools.has("--dry");
  const guildId = options["--guild"] ?? (dry ? "guild-0" : undefined);
  if (guildId === undefined) { process.stderr.write("discord-organizer run: --guild is required (or use --dry)\n"); return 2; }

  const { endpoint, infer, model: defaultModel } = resolveInfer(options["--endpoint"]);
  const model = options["--model"] ?? defaultModel;

  let transport: DiscordTransport;
  let dryHandle: ReturnType<typeof inMemoryGuild> | null = null;
  if (dry) {
    dryHandle = inMemoryGuild({
      guild: { id: guildId, name: "dry-run guild" },
      channels: [{ name: "general", topic: "the default channel" }, { name: "off-topic" }],
      roles: [{ name: "@everyone" }],
    });
    transport = dryHandle.transport;
  } else {
    transport = discordRestTransport({});
  }

  const result = await runDiscordOrganizer(infer, transport, {
    id: `discord-organizer:${guildId}`,
    guildId,
    goal,
    model,
    capabilities: capabilitiesOf(options["--capabilities"]),
    ...(options["--system"] === undefined ? {} : { system: options["--system"] }),
    ...(options["--max-steps"] === undefined ? {} : { maxSteps: Number(options["--max-steps"]) }),
    onStep: (step) => {
      if (bools.has("--json")) return;
      const acts = step.toolRuns.map((tr) => `${tr.call.name}:${tr.status}`).join(" ");
      process.stderr.write(`  step ${step.index + 1} · ${endpoint.id}/${model}${acts ? ` · ${acts}` : " · (final)"}\n`);
    },
  });

  if (bools.has("--json")) {
    process.stdout.write(JSON.stringify({
      guild: guildId, endpoint: endpoint.id, model,
      stop: result.stop, steps: result.steps, regime: result.classification.regime,
      summary: result.summary, facts: result.facts.length,
      ...(dryHandle === null ? {} : { posts: dryHandle.posts, channels: dryHandle.channelsNow(), personas: dryHandle.personasNow().map((p) => p.name) }),
    }, null, 2) + "\n");
    return 0;
  }

  process.stdout.write(
    `\nrun · guild ${guildId} · ${endpoint.id}/${model} · ${result.classification.regime} · ${result.steps} step(s)\n` +
    `stop: ${result.stop}\nsummary: ${result.summary ?? "(none)"}\ntopology edges grown: ${result.facts.length}\n`,
  );
  if (dryHandle !== null) {
    process.stdout.write("\ndry-run guild after the run:\n");
    process.stdout.write(`  channels: ${dryHandle.channelsNow().map((c) => c.name).join(", ")}\n`);
    const personas = dryHandle.personasNow();
    if (personas.length > 0) process.stdout.write(`  personas (bots): ${personas.map((p) => p.name).join(", ")}\n`);
    process.stdout.write("  posts:\n");
    for (const post of dryHandle.posts) process.stdout.write(`    [${post.as}] ${post.content}\n`);
  }
  return 0;
}

async function cmdMeasure(options: Record<string, string>, bools: Set<string>): Promise<number> {
  const dry = bools.has("--dry");
  const guildId = options["--guild"] ?? (dry ? "guild-0" : undefined);
  if (guildId === undefined) { process.stderr.write("discord-organizer measure: --guild is required (or use --dry)\n"); return 2; }
  const root = options["--root"];

  let transport: DiscordTransport;
  let handle: InMemoryHandle | null = null;
  if (dry) {
    handle = sampleGuild();
    await seedBuriedKnowledge(handle);
    transport = handle.transport;
  } else {
    transport = discordRestTransport({});
  }

  const exportedCount = root === undefined ? 0 : await countDurableExports(root, guildId);
  const { observation, measurement } = await witnessServer(transport, guildId, { exportedCount });

  let rescued: readonly { kind: string; slug: string }[] = [];
  if (bools.has("--rescue")) {
    const target = root ?? `${process.cwd()}/data`;
    rescued = await rescueAll(target, guildId, measurement.candidates, new Date().toISOString());
  }

  if (bools.has("--json")) {
    process.stdout.write(JSON.stringify({ observation, measurement, rescued }, null, 2) + "\n");
    return 0;
  }

  process.stdout.write(`\nmeasure · ${observation.guildName} (${guildId}) · ${observation.channels.length} channels · ${observation.memberCount ?? "?"} members\n\n`);
  process.stdout.write(`enclosure: ${Math.round(measurement.enclosure * 100)}% of observed capital is platform-trapped\n`);
  process.stdout.write(`dependency: ${Math.round(measurement.dependency * 100)}%   ·   buried knowledge: ${measurement.candidates.length} item(s)\n\n`);
  process.stdout.write("capital (present forms, ▣ durable / ▤ trapped):\n");
  for (const c of [...measurement.capital].filter((c) => c.score >= 0.15).sort((a, b) => b.score - a.score)) {
    const bar = "█".repeat(Math.round(c.score * 10)).padEnd(10, "·");
    process.stdout.write(`  ${c.durable ? "▣" : "▤"} ${bar} ${c.label}\n`);
  }
  process.stdout.write("\n§13 criteria reading weak/absent (where to act):\n");
  for (const c of measurement.criteria.filter((c) => c.status === "absent" || c.status === "weak")) {
    process.stdout.write(`  · ${c.criterion} [${c.status}] — ${c.note}\n`);
  }
  process.stdout.write(`\nverdict: ${measurement.verdict}\n`);
  if (bools.has("--rescue")) {
    process.stdout.write(`\nrescued ${rescued.length} buried item(s) to durable form: ${rescued.map((r) => `${r.kind}/${r.slug}`).join(", ") || "(none new)"}\n`);
  } else if (measurement.candidates.length > 0) {
    process.stdout.write(`\n(${measurement.candidates.length} buried item(s); re-run with --rescue to export them to durable form)\n`);
  }
  return 0;
}

function cmdTend(options: Record<string, string>): number {
  const guildId = options["--guild"];
  const charter = options["--charter"];
  if (guildId === undefined || charter === undefined) {
    process.stderr.write("discord-organizer tend: --guild and --charter are required\n");
    return 2;
  }
  if (!botTokenProjection().present) {
    process.stderr.write("discord-organizer tend: no bot token present (set DISCORD_BOT_TOKEN or DISCORD_TOKEN)\n");
    return 1;
  }
  process.stderr.write(`tending guild ${guildId} autonomously — ctrl-c to stop\n`);
  const tending = tendGuild(
    {
      guildId,
      charter,
      ...(options["--endpoint"] === undefined ? {} : { endpoint: options["--endpoint"] }),
      ...(options["--model"] === undefined ? {} : { model: options["--model"] }),
      capabilities: capabilitiesOf(options["--capabilities"]),
      ...(options["--max-steps"] === undefined ? {} : { maxSteps: Number(options["--max-steps"]) }),
    },
    {
      onReady: (selfUserId) => process.stderr.write(`ready as user ${selfUserId}\n`),
      onPulse: (result) => process.stdout.write(`pulse · ${result.event.type} → ${result.run.stop}: ${result.run.summary ?? ""}\n`),
      onError: (error) => process.stderr.write(`tend error: ${error.message}\n`),
    },
  );
  process.on("SIGINT", () => { tending.close(); process.exit(0); });
  return -1; // keep the process alive
}

async function main(): Promise<number> {
  const { command, options, bools } = parse(process.argv.slice(2));
  if (bools.has("--help") || bools.has("-h") || command === "" || command === "help") usage(command === "" ? 1 : 0);
  switch (command) {
    case "tools": return cmdTools();
    case "run": return await cmdRun(options, bools);
    case "measure": return await cmdMeasure(options, bools);
    case "tend": return cmdTend(options);
    default:
      process.stderr.write(`unknown command: ${command}\n`);
      usage(2);
  }
}

main().then((code) => { if (code >= 0) process.exit(code); }).catch((error) => {
  process.stderr.write(`discord-organizer: ${(error as Error).message}\n`);
  process.exit(1);
});
