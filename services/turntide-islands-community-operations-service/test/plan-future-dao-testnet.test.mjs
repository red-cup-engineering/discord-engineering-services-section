import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { planFutureDaoTestnet, validateDesiredState } from '../src/plan-future-dao-testnet.mjs';

const desiredState = () => JSON.parse(readFileSync(new URL('../../../../../../public-services-section/services/public-social-services-section/services/turntide-islands/content/configurations/future-dao-deployment.json', import.meta.url), 'utf8'));

test('future DAO desired state is an unadmitted, testnet-first, human-governed plan', () => {
  const state = desiredState();
  assert.doesNotThrow(() => validateDesiredState(state));
  assert.equal(state.status, 'unadmitted-testnet-first');
  assert.equal(state.safety.testnetFirst, true);
  assert.deepEqual(Object.values(state.unresolvedChoices), Array(Object.keys(state.unresolvedChoices).length).fill(null));
  assert.match(JSON.stringify(state), /no recovered historical EVM DAO/u);
});

test('testnet plan is non-executable and preserves Zelo and deployment boundaries', () => {
  const state = desiredState();
  const plan = planFutureDaoTestnet({ desiredState: state });
  assert.equal(plan.status, 'blocked-pending-community-admission');
  assert.deepEqual(plan.externalEffects, []);
  assert.ok(plan.requiredAdmissions.includes('custody-signers-threshold-recovery-and-conflict-policy'));
  assert.ok(plan.prohibitedAutomationActions.includes('sign-transactions'));
  assert.doesNotMatch(JSON.stringify(plan), /0x[0-9a-f]{40}|private.?key|mnemonic|token/i);
});

test('planning fails closed if a choice is invented or a human safety boundary is removed', () => {
  const selectedChain = desiredState();
  selectedChain.unresolvedChoices.chain = 'eip155:1';
  assert.throws(() => planFutureDaoTestnet({ desiredState: selectedChain }), /must remain unresolved/u);
  const signingBot = desiredState();
  signingBot.zelo.mustNot = signingBot.zelo.mustNot.filter((action) => action !== 'sign-transactions');
  assert.throws(() => planFutureDaoTestnet({ desiredState: signingBot }), /Zelo prohibition missing/u);
});
