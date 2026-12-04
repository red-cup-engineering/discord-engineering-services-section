import assert from "node:assert/strict";
import test from "node:test";

import { reconcileDiscordNewsTerritory } from "../src/reconcile-discord-news-territory.mjs";

test("dry-run reconciliation consumes an injected stable territory planner without Discord effects", async () => {
  const specification = { type: "DiscordNewsTerritorySpecification", version: 1 };
  const plan = { type: "DiscordNewsTerritoryPlan", guildId: "guild-tti", provider: "urn:ame:coesite-operations:discord-territory-planning-service", planDigest: "urn:sha256:plan", operations: [] };
  const result = await reconcileDiscordNewsTerritory({ specification, token: "not-a-live-token", dryRun: true, planDiscordNewsTerritory: (input) => {
    assert.equal(input, specification);
    return plan;
  } });
  assert.deepEqual(result, { type: "TTIDiscordNewsTerritoryDryRun", plan, effects: [] });
});
