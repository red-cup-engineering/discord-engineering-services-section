/**
 * Invocation-bounded WitnessJournal byte custody for the Turntide Islands settlement.
 *
 * Current provider law (witness-journal-rdf-projection-service 1.0.2) refuses every
 * settlement read or write without an explicitly injected byte custody and
 * category lookup; there is deliberately no ambient singleton and no default
 * persistent path here, matching resource-brokerage-service-section's
 * createWitnessJournalDataRootBinding. The category index half is transitional: per the
 * 2026-07-27 chain-and-bucket canonical-data cut, chain eip155 state is the
 * durable reference holder and witness-journal-category-reference-index-service is slated
 * for retirement once the chain seal path is live.
 */
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { randomUUID } from "node:crypto";
import { createImmutableContentCustody } from "@red-cup-engineering/immutable-content-custody-service";
import { createCategoryReferenceIndex } from "@red-cup-engineering/category-reference-index-service";
import { walkPosixPathsSync } from "@red-cup-engineering/path-walking-service";

function requiredDataRoot(value) {
  if (typeof value !== "string" || value.trim() === "") throw new Error("WitnessJournal data root must be named explicitly (TURNTIDE_WITNESS_JOURNAL_DATA_ROOT or an explicit option)");
  return resolve(value);
}

function objectPath(root, key) {
  if (typeof key !== "string" || key.length === 0 || key.includes("\0")) throw new TypeError("WitnessJournal object key must be nonempty");
  const path = resolve(root, "objects", ...key.split("/"));
  const base = resolve(root, "objects");
  if (path !== base && !path.startsWith(`${base}${sep}`)) throw new Error("WitnessJournal object key escapes its explicit data root");
  return path;
}

function filesBelow(root) {
  return walkPosixPathsSync({ root, missing: "empty", paths: "absolute", result: "paths", symlinks: "skip", includeFile: ({ name }) => !name.endsWith(".media-type") }).files;
}

export function createTurntideWitnessJournalBinding(dataRoot) {
  const root = requiredDataRoot(dataRoot);
  const store = Object.freeze({
    async putCurrent(key, { body, mediaType = "application/octet-stream" }) {
      const path = objectPath(root, key);
      const bytes = Buffer.from(body);
      mkdirSync(dirname(path), { recursive: true });
      const nonce = randomUUID();
      const temporary = `${path}.${nonce}.tmp`;
      writeFileSync(temporary, bytes);
      renameSync(temporary, path);
      writeFileSync(`${path}.media-type`, `${mediaType}\n`);
      return Object.freeze({ conflict: false });
    },
    async get(key) {
      const path = objectPath(root, key);
      let body;
      try { body = readFileSync(path); } catch (error) { if (error?.code === "ENOENT") return null; throw error; }
      let mediaType = "application/octet-stream";
      try { mediaType = readFileSync(`${path}.media-type`, "utf8").trim() || mediaType; } catch (error) { if (error?.code !== "ENOENT") throw error; }
      return Object.freeze({ body, mediaType });
    },
    async list(prefix, continuationToken) {
      if (continuationToken !== undefined) throw new Error("WitnessJournal data-root transport does not accept a foreign continuation token");
      const base = resolve(root, "objects");
      const keys = filesBelow(base).map((path) => relative(base, path).split(sep).join("/")).filter((key) => key.startsWith(prefix)).sort();
      return Object.freeze({ keys: Object.freeze(keys), continuationToken: undefined });
    },
  });
  return Object.freeze({
    custody: createImmutableContentCustody({ store }),
    categoryIndex: createCategoryReferenceIndex({ r2: store }),
  });
}

/** Binding from the environment, or null when no root is named — callers keep
 * their existing fail-closed behavior instead of inventing a default path. */
export function turntideWitnessJournalBindingFromEnvironment(source = process.env) {
  const root = source.TURNTIDE_WITNESS_JOURNAL_DATA_ROOT;
  if (typeof root !== "string" || root.trim() === "") return null;
  return createTurntideWitnessJournalBinding(root);
}
