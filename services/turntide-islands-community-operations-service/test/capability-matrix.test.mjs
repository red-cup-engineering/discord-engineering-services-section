import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";

const matrix = JSON.parse(readFileSync(new URL("../data/capability-matrix.json", import.meta.url), "utf8"));
const statuses = new Set(["live-evidenced", "implemented-unverified", "live-partial", "blocked", "not-evidenced"]);

test("capability matrix is a complete evidence baseline", () => {
  assert.equal(matrix.type, "TTICommunityCapabilityMatrix");
  assert.equal(matrix.version, 1);
  assert.equal(matrix.capabilities.length, 12);
  assert.equal(new Set(matrix.capabilities.map((capability) => capability.id)).size, 12);
  for (const capability of matrix.capabilities) {
    assert.ok(statuses.has(capability.status));
    assert.match(capability.priority, /^P[0-2]$/u);
    assert.ok(Array.isArray(capability.evidence) && capability.evidence.length > 0);
    assert.ok(capability.gap.length > 0);
    assert.ok(capability.acceptanceTest.length > 0);
  }
});
