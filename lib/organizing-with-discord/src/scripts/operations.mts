#!/usr/bin/env node
/**
 * discord-organizer-ops — the thin stdin/stdout Discord operation surface.
 *
 * Domain logic lives in the pure modules; this bin is a process boundary over
 * them, shaped for the 561 Group Operations Manifold's package-bin transport
 * (request body → stdin, stdout → response):
 *
 *   discord-organizer-ops tools            print the operation vocabulary (JSON) — discovery
 *   discord-organizer-ops token            print the bot-token presence projection (redacted)
 *   discord-organizer-ops exec --guild G   read one tool call (or a JSON array of them) from
 *                                stdin, execute against the live guild, and write
 *                                one ToolRun outcome per line (JSONL)
 *
 * `exec` is the executable form of the operation vocabulary: it runs the SAME
 * dispatch the agentic loop runs, so the manifold and an agent take identical
 * paths into the guild.
 */
import process from "node:process";
import type { ToolCall } from "@emsenn/organizing-with-agents/algebra";
import { valueOf } from "@emsenn/relating";
import { OPERATIONS } from "../operations.mjs";
import { botTokenProjection } from "../holography.mjs";
import { discordExecutor } from "../dispatch.mjs";
import { discordRestTransport } from "../transport.mjs";

async function readStdin(): Promise<string> {
  if (process.stdin.isTTY) return "";
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks).toString("utf8");
}

function toolCallsFrom(raw: string): readonly ToolCall[] {
  const trimmed = raw.trim();
  if (trimmed.length === 0) return [];
  // Accept a single JSON object, a JSON array, or JSONL (one object per line).
  const parseOne = (text: string): ToolCall => {
    const value = JSON.parse(text) as Record<string, unknown>;
    const name = typeof value["name"] === "string" ? value["name"] : "";
    return { name, arguments: (value["arguments"] ?? {}) as ToolCall["arguments"] };
  };
  if (trimmed.startsWith("[")) {
    return (JSON.parse(trimmed) as unknown[]).map((v) => {
      const value = v as Record<string, unknown>;
      return { name: typeof value["name"] === "string" ? value["name"] : "", arguments: (value["arguments"] ?? {}) as ToolCall["arguments"] };
    });
  }
  if (trimmed.startsWith("{") && trimmed.includes("\n")) {
    return trimmed.split("\n").map((line) => line.trim()).filter((line) => line.length > 0).map(parseOne);
  }
  return [parseOne(trimmed)];
}

function cmdTools(): number {
  process.stdout.write(JSON.stringify(OPERATIONS.map((op) => ({
    name: op.name, capability: op.capability, readOnly: op.readOnly,
    description: op.tool.description, parameters: op.tool.parameters,
  })), null, 2) + "\n");
  return 0;
}

function cmdToken(): number {
  process.stdout.write(JSON.stringify(botTokenProjection(), null, 2) + "\n");
  return 0;
}

async function cmdExec(guildId: string | undefined): Promise<number> {
  if (guildId === undefined) { process.stderr.write("discord-organizer-ops exec: --guild is required\n"); return 2; }
  const calls = toolCallsFrom(await readStdin());
  if (calls.length === 0) { process.stderr.write("discord-organizer-ops exec: no tool call on stdin\n"); return 2; }
  const transport = discordRestTransport({});
  const executor = discordExecutor(transport, `discord-organizer-ops:${guildId}`, guildId);
  for (const call of calls) {
    const outcome = await executor.execute(call);
    const tr = outcome.toolRun;
    process.stdout.write(JSON.stringify({
      name: tr.call.name, status: tr.status, charge: valueOf(tr.charge).name, gate: tr.gate, ran: tr.ran,
      ...(tr.output === undefined ? {} : { output: tr.output }),
      ...(tr.reason === undefined ? {} : { reason: tr.reason }),
      facts: outcome.facts.length,
    }) + "\n");
  }
  return 0;
}

async function main(): Promise<number> {
  const [command, ...rest] = process.argv.slice(2);
  switch (command) {
    case "tools": return cmdTools();
    case "token": return cmdToken();
    case "exec": {
      const i = rest.indexOf("--guild");
      return await cmdExec(i >= 0 ? rest[i + 1] : undefined);
    }
    default:
      process.stderr.write("usage: discord-organizer-ops <tools|token|exec --guild G>\n");
      return command === undefined ? 1 : 2;
  }
}

main().then((code) => process.exit(code)).catch((error) => {
  process.stderr.write(`discord-organizer-ops: ${(error as Error).message}\n`);
  process.exit(1);
});
