const FLOW = Object.freeze([
  'proposal',
  'public-discussion',
  'published-quorum-rule',
  'vote',
  'durable-decision-record',
  'human-authorized-implementation',
  'reflection-and-appeal',
]);

export function planFutureDaoTestnet({ desiredState }) {
  validateDesiredState(desiredState);
  return Object.freeze({
    type: 'TTIFutureDAOTestnetAdmissionPlan',
    version: 1,
    status: 'blocked-pending-community-admission',
    externalEffects: Object.freeze([]),
    requiredAdmissions: Object.freeze([...desiredState.admissionGates.requiredBeforeTestnet]),
    unresolvedChoices: Object.freeze(Object.keys(desiredState.unresolvedChoices)),
    prohibitedAutomationActions: Object.freeze([...desiredState.zelo.mustNot]),
  });
}

export function validateDesiredState(desiredState) {
  if (!desiredState || desiredState.type !== 'TTIFutureDAODeploymentDesiredState' || desiredState.version !== 1) {
    throw new TypeError('TTIFutureDAODeploymentDesiredState version 1 is required');
  }
  if (desiredState.status !== 'unadmitted-testnet-first' || desiredState.safety?.testnetFirst !== true) {
    throw new TypeError('desired state must remain unadmitted and testnet-first');
  }
  if (JSON.stringify(desiredState.governanceFlow) !== JSON.stringify(FLOW)) {
    throw new TypeError('desired state must contain the complete governance flow');
  }
  if (!Array.isArray(desiredState.admissionGates?.requiredBeforeTestnet) || desiredState.admissionGates.requiredBeforeTestnet.length < 6) {
    throw new TypeError('testnet admissions are incomplete');
  }
  if (!desiredState.unresolvedChoices || Object.values(desiredState.unresolvedChoices).some((value) => value !== null)) {
    throw new TypeError('chain, platform, and custody choices must remain unresolved');
  }
  const forbidden = new Set(desiredState.forbiddenUntilAdmitted);
  for (const action of ['wallet-or-key-creation', 'contract-deployment', 'asset-or-token-issuance-or-claim', 'production-voting-or-execution']) {
    if (!forbidden.has(action)) throw new TypeError(`missing forbidden action: ${action}`);
  }
  const prohibited = new Set(desiredState.zelo?.mustNot);
  for (const action of ['create-or-custody-wallets-or-keys', 'sign-transactions', 'cast-or-delegate-votes', 'execute-governance-decisions', 'resolve-appeals']) {
    if (!prohibited.has(action)) throw new TypeError(`Zelo prohibition missing: ${action}`);
  }
}
