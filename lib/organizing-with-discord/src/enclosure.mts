/**
 * enclosure — the de-enclosing action: convert platform-trapped capital into
 * durable capital.
 *
 * capital.md §12 names the move directly: archive rules, onboarding guides, FAQs,
 * decisions, documentation, emergency protocols, and community histories OUT of
 * Discord into "a website, wiki, Git repository, shared drive, mailing list, or
 * federated/open platform." discord.md names the target: Discord's search/pins
 * are a weak archive — an "anti-archive" that "buries knowledge as fast as it
 * records it." This module rescues a buried-knowledge candidate (./capital) into
 * a durable, exportable markdown file in the corpus's own flatfile form, written
 * to a `durable/<guild>/` store on the data mount — outside Discord's enclosure,
 * indexable, portable, and owned by the community rather than the platform.
 *
 * It does NOT delete anything from Discord (the original stays; rescue is
 * additive) and it touches nothing the automate/keep-human boundary reserves.
 */
import { mkdir, readdir, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import path from "node:path";
import type { KnowledgeCandidate } from "./capital.mjs";

/** The durable export store for a guild, outside Discord. */
export function durableRoot(root: string, guildId: string): string {
  return path.join(root, "durable", guildId);
}

function slugify(text: string): string {
  return text
    .toLowerCase()
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/https?:\/\/\S+/g, " ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .split("-")
    .filter((w) => w.length > 0)
    .slice(0, 8)
    .join("-") || "untitled";
}

/** A stable id for a candidate, so re-running never double-exports the same item. */
export function candidateId(candidate: KnowledgeCandidate): string {
  return createHash("sha256")
    .update(`${candidate.channelId}\n${candidate.messageId}\n${candidate.content}`)
    .digest("hex")
    .slice(0, 12);
}

/** The result of one rescue. */
export type DurableExport = Readonly<{
  id: string;
  path: string;
  slug: string;
  kind: string;
}>;

function frontmatter(candidate: KnowledgeCandidate, id: string, now: string): string {
  const title = `${candidate.kind ?? "note"} — #${candidate.channelName}`;
  const tags = ["discord-rescue", "durable", candidate.kind ?? "note"].map((t) => t.replace(/\s+/g, "-"));
  return [
    "---",
    `title: ${JSON.stringify(title)}`,
    `description: ${JSON.stringify(`Durable export of ${candidate.kind ?? "knowledge"} rescued from the Discord channel #${candidate.channelName}, so the community owns it outside the platform.`)}`,
    `tags: [${tags.join(", ")}]`,
    `date-created: ${now.slice(0, 10)}`,
    `rescued-from: discord`,
    `source-channel: ${JSON.stringify(candidate.channelName)}`,
    `source-author: ${JSON.stringify(candidate.author)}`,
    `rescue-id: ${id}`,
    "---",
  ].join("\n");
}

/**
 * Rescue one buried-knowledge candidate to a durable markdown file. Returns null
 * when an export with the same id already exists (idempotent). The file carries
 * the rescued content verbatim plus a short note on where it came from and why a
 * durable copy exists — converting trapped archival capital into ownable,
 * exportable capital.
 */
export async function exportKnowledge(
  root: string,
  guildId: string,
  candidate: KnowledgeCandidate,
  now: string,
): Promise<DurableExport | null> {
  const dir = durableRoot(root, guildId);
  await mkdir(dir, { recursive: true });
  const id = candidateId(candidate);
  const existing = await readdir(dir).catch(() => [] as string[]);
  if (existing.some((f) => f.includes(id))) return null;

  const slug = slugify(candidate.content);
  const fileName = `${slug}-${id}.md`;
  const body = [
    frontmatter(candidate, id, now),
    "",
    `# ${candidate.kind ?? "Note"} from #${candidate.channelName}`,
    "",
    candidate.content.trim(),
    "",
    "---",
    "",
    `*Rescued from Discord (#${candidate.channelName}, by ${candidate.author}) into durable, exportable form. ` +
      `The original remains in Discord; this copy exists so the community's knowledge is not trapped in a ` +
      `platform it does not own — it can be moved to a wiki, repository, or site.*`,
    "",
  ].join("\n");
  const target = path.join(dir, fileName);
  await writeFile(target, body, "utf8");
  return Object.freeze({ id, path: target, slug, kind: candidate.kind ?? "note" });
}

/** How many durable exports already exist for a guild (feeds the exportability
 *  criterion: rescued / (rescued + still-buried)). */
export async function countDurableExports(root: string, guildId: string): Promise<number> {
  const dir = durableRoot(root, guildId);
  const files = await readdir(dir).catch(() => [] as string[]);
  return files.filter((f) => f.endsWith(".md")).length;
}

/** Rescue every candidate not already exported; returns the new exports. */
export async function rescueAll(
  root: string,
  guildId: string,
  candidates: readonly KnowledgeCandidate[],
  now: string,
): Promise<readonly DurableExport[]> {
  const exports: DurableExport[] = [];
  for (const candidate of candidates) {
    const result = await exportKnowledge(root, guildId, candidate, now);
    if (result !== null) exports.push(result);
  }
  return Object.freeze(exports);
}
