import { test } from 'node:test';
import assert from 'node:assert/strict';
import { atlasProviderView, atlasRevision2Draft } from '../src/fixtures/atlas.ts';
import {
  acceptOption,
  assertConsentForExecution,
  confirmOption,
  counterOption,
  findMaterialChanges,
  invalidateForMaterialChange,
  requestCancellation,
  withdrawRequest,
  type ConsentResult,
  type ConsentView,
  type DecisionInput,
} from '../src/consent/index.ts';
import { ConsentLedger } from '../src/consent/ledger.ts';
import type { ProviderRequestView } from '../src/shared/api.ts';

const REQUEST = 'REQ-ATLAS-1';
const REVISION = 'REV-ATLAS-1';
const OPTION_A = 'OPT-ATLAS-1-A';
const OPTION_B = 'OPT-ATLAS-1-B';
const CLIENT = 'sample-client-maya';
const PROVIDER = 'sample-provider-freelancer';
const T0 = '2026-12-18T11:00:00-05:00';
const T1 = '2026-12-18T11:15:00-05:00';
const T2 = '2026-12-18T11:30:00-05:00';

function must<T>(result: ConsentResult<T>): T {
  if (!result.ok) assert.fail(`${result.error.code}: ${result.error.message}`);
  return result.data;
}

function acceptInput(overrides: Partial<DecisionInput> = {}): DecisionInput {
  return {
    requestId: REQUEST,
    revisionId: REVISION,
    version: 1,
    optionId: OPTION_A,
    expectedRevisionState: 'Published',
    actor: { accountId: CLIENT, role: 'client' },
    at: T0,
    ...overrides,
  };
}

function confirmInput(overrides: Partial<DecisionInput> = {}): DecisionInput {
  return {
    requestId: REQUEST,
    revisionId: REVISION,
    version: 1,
    optionId: OPTION_A,
    expectedRevisionState: 'Accepted',
    actor: { accountId: PROVIDER, role: 'provider' },
    at: T1,
    ...overrides,
  };
}

function approvedView(): ProviderRequestView {
  const view = atlasProviderView();
  must(acceptOption(view, acceptInput({ consentId: 'CON-CLIENT-1' })));
  must(confirmOption(view, confirmInput({ consentId: 'CON-PROVIDER-1' })));
  return view;
}

function addSecondOption(view: ProviderRequestView): void {
  const option = structuredClone(view.revisions[0].options[0]);
  option.optionId = OPTION_B;
  option.label = 'Alternative option in the other tab';
  view.revisions[0].options.push(option);
}

function audit(view: ProviderRequestView) {
  return (view as ConsentView).consentAudit!;
}

test('F6 CD01: client acceptance records actor, role, revision, option, action and timestamp', () => {
  const view = atlasProviderView();
  const optionsBefore = structuredClone(view.revisions[0].options);
  const consent = must(acceptOption(view, acceptInput({ consentId: 'CON-CLIENT-1' })));

  assert.deepEqual(
    {
      id: consent.id,
      actorAccountId: consent.actorAccountId,
      role: consent.role,
      requestId: consent.requestId,
      revisionId: consent.revisionId,
      optionId: consent.optionId,
      action: consent.action,
      expectedRevisionState: consent.expectedRevisionState,
      at: consent.at,
    },
    {
      id: 'CON-CLIENT-1',
      actorAccountId: CLIENT,
      role: 'client',
      requestId: REQUEST,
      revisionId: REVISION,
      optionId: OPTION_A,
      action: 'accept',
      expectedRevisionState: 'Published',
      at: T0,
    },
  );
  assert.equal(view.revisions[0].state, 'Accepted');
  assert.equal(view.request.state, 'Negotiating');
  assert.deepEqual(view.revisions[0].options, optionsBefore, 'published options are immutable');
  assert.equal(audit(view).snapshots.length, 1);
});

test('F6 F14: provider confirmation independently binds the same revision and option', () => {
  const view = atlasProviderView();
  must(acceptOption(view, acceptInput()));
  const consent = must(confirmOption(view, confirmInput({ consentId: 'CON-PROVIDER-1' })));

  assert.equal(consent.actorAccountId, PROVIDER);
  assert.equal(consent.role, 'provider');
  assert.equal(consent.action, 'confirm');
  assert.equal(consent.revisionId, REVISION);
  assert.equal(consent.optionId, OPTION_A);
  assert.equal(consent.expectedRevisionState, 'Accepted');
  assert.equal(consent.at, T1);
  assert.equal(view.revisions[0].state, 'Confirmed');
  assert.equal(view.request.state, 'Agreed');
  assert.deepEqual(view.consents.map((c) => c.role), ['client', 'provider']);
  assert.equal(audit(view).snapshots.length, 2);
});

test('F6: provider cannot confirm before client acceptance or for a different option', () => {
  const before = atlasProviderView();
  const early = confirmOption(before, confirmInput());
  assert.equal(early.ok, false);
  if (!early.ok) assert.equal(early.error.code, 'INVALID_TRANSITION');
  assert.equal(before.revisions[0].state, 'Published');

  const view = atlasProviderView();
  addSecondOption(view);
  must(acceptOption(view, acceptInput()));
  const different = confirmOption(view, confirmInput({ optionId: OPTION_B }));
  assert.equal(different.ok, false);
  if (!different.ok) assert.equal(different.error.code, 'CONFLICT');
  assert.equal(view.revisions[0].state, 'Accepted');
  assert.equal(view.consents.length, 1);
});

test('F13 N4: acceptance requires both the expected version and expected state', () => {
  const wrongVersion = atlasProviderView();
  const versionResult = acceptOption(wrongVersion, acceptInput({ version: 2 }));
  assert.equal(versionResult.ok, false);
  if (!versionResult.ok) assert.equal(versionResult.error.code, 'STALE_REVISION');
  assert.equal(wrongVersion.consents.length, 0);

  const wrongState = atlasProviderView();
  const stateResult = acceptOption(wrongState, acceptInput({ expectedRevisionState: 'Accepted' }));
  assert.equal(stateResult.ok, false);
  if (!stateResult.ok) assert.equal(stateResult.error.code, 'STALE_REVISION');
  assert.equal(wrongState.consents.length, 0);

  const confirmView = atlasProviderView();
  must(acceptOption(confirmView, acceptInput()));
  const confirmState = confirmOption(confirmView, confirmInput({ expectedRevisionState: 'Published' }));
  assert.equal(confirmState.ok, false);
  if (!confirmState.ok) assert.equal(confirmState.error.code, 'STALE_REVISION');
});

test('F13 N4: stale, withdrawn, countered, expired and superseded revisions are rejected', () => {
  for (const state of ['Stale', 'Withdrawn', 'Countered', 'Expired', 'Draft'] as const) {
    const view = atlasProviderView();
    view.revisions[0].state = state;
    const result = acceptOption(view, acceptInput({ expectedRevisionState: state }));
    assert.equal(result.ok, false, state);
    if (!result.ok) assert.equal(result.error.code, 'STALE_REVISION', state);
    assert.equal(view.consents.length, 0, state);
  }

  const superseded = atlasProviderView();
  superseded.revisions[0].supersededBy = 'REV-ATLAS-2';
  const result = acceptOption(superseded, acceptInput());
  assert.equal(result.ok, false);
  if (!result.ok) assert.equal(result.error.code, 'STALE_REVISION');

  const oldRevision = atlasProviderView();
  const revision2 = atlasRevision2Draft();
  oldRevision.revisions.push(revision2);
  oldRevision.request.currentRevisionId = revision2.revisionId;
  const oldResult = acceptOption(oldRevision, acceptInput());
  assert.equal(oldResult.ok, false);
  if (!oldResult.ok) assert.equal(oldResult.error.code, 'STALE_REVISION');
});

test('F6 F13: explicit expiry is checked at acceptance; forecast movement alone is not expiry', () => {
  const expired = atlasProviderView();
  expired.revisions[0].validUntil = '2026-12-18T10:30:00-05:00';
  const result = acceptOption(expired, acceptInput());
  assert.equal(result.ok, false);
  if (!result.ok) assert.equal(result.error.code, 'STALE_REVISION');
  assert.equal(expired.revisions[0].state, 'Expired');
  assert.equal(expired.request.state, 'Estimating');
  assert.equal(expired.consents.length, 0);

  const forecastMoved = atlasProviderView();
  forecastMoved.revisions[0].decisionDay = '2026-12-19';
  forecastMoved.revisions[0].validUntil = '2026-12-20T10:30:00-05:00';
  assert.equal(acceptOption(forecastMoved, acceptInput()).ok, true);
});

test('A3: two tabs accepting different options produce exactly one winner and no writes', () => {
  const view = atlasProviderView();
  const baselineBefore = structuredClone(view.baseline);
  addSecondOption(view);

  const first = acceptOption(view, acceptInput({ at: T0 }));
  const second = acceptOption(view, acceptInput({ optionId: OPTION_B, at: T1 }));

  assert.equal(first.ok, true);
  assert.equal(second.ok, false);
  if (!second.ok) assert.equal(second.error.code, 'CONFLICT');
  assert.equal(view.consents.filter((c) => c.action === 'accept').length, 1);
  assert.equal(view.consents[0].optionId, OPTION_A);
  assert.deepEqual(view.baseline, baselineBefore, 'neither click writes delivery issues');
});

test('A3: the ledger compare-and-swap rejects a stale tab before applying its choice', () => {
  const initial = atlasProviderView();
  addSecondOption(initial);
  const ledger = new ConsentLedger(initial);
  const tabVersion = ledger.version;

  const first = ledger.accept(acceptInput({ optionId: OPTION_A }), tabVersion);
  const losingTab = ledger.accept(acceptInput({ optionId: OPTION_B, at: T1 }), tabVersion);

  assert.equal(first.ok, true);
  assert.equal(losingTab.ok, false);
  if (!losingTab.ok) assert.equal(losingTab.error.code, 'CONFLICT');
  assert.equal(ledger.read().consents.filter((c) => c.action === 'accept').length, 1);
  assert.equal(ledger.read().revisions[0].state, 'Accepted');
  assert.equal(ledger.version, 1);
});

test('T12: repeated acceptance and confirmation clicks do not duplicate consent', () => {
  const view = atlasProviderView();
  const first = must(acceptOption(view, acceptInput({ consentId: 'CON-CLIENT-1' })));
  const repeated = must(acceptOption(view, acceptInput({ consentId: 'CON-CLIENT-2', at: T1 })));
  assert.equal(repeated.id, first.id);
  assert.equal(view.consents.filter((c) => c.action === 'accept').length, 1);

  const provider = must(confirmOption(view, confirmInput({ consentId: 'CON-PROVIDER-1' })));
  const providerRetry = must(confirmOption(view, confirmInput({ consentId: 'CON-PROVIDER-2', at: T2 })));
  assert.equal(providerRetry.id, provider.id);
  assert.equal(view.consents.filter((c) => c.action === 'confirm').length, 1);
  assert.equal(view.consents.length, 2);
});

test('F13: counter retires the current revision and returns the request to provider review', () => {
  const view = atlasProviderView();
  const baselineBefore = structuredClone(view.baseline);
  const consent = must(counterOption(view, {
    requestId: REQUEST,
    revisionId: REVISION,
    version: 1,
    expectedRevisionState: 'Published',
    preferences: { addLocks: ['D-202'], budget: null, laterDate: '2026-12-30', note: 'Keep usage insights.' },
    actor: { accountId: CLIENT, role: 'client' },
    at: T0,
    consentId: 'CON-COUNTER-1',
  }));

  assert.equal(consent.action, 'counter');
  assert.equal(consent.optionId, null);
  assert.deepEqual(consent.counter?.addLocks, ['D-202']);
  assert.equal(view.revisions[0].state, 'Countered');
  assert.equal(view.request.state, 'Estimating');
  assert.deepEqual(view.baseline, baselineBefore);

  const accept = acceptOption(view, acceptInput({ at: T1 }));
  assert.equal(accept.ok, false);
  if (!accept.ok) assert.equal(accept.error.code, 'STALE_REVISION');
});

test('F13 G3a: withdrawal before acceptance retires open offers and leaves delivery untouched', () => {
  const view = atlasProviderView();
  const baselineBefore = structuredClone(view.baseline);
  const outcome = must(withdrawRequest(view, {
    requestId: REQUEST,
    revisionId: REVISION,
    actor: { accountId: CLIENT, role: 'client' },
    at: T0,
    consentId: 'CON-WITHDRAW-1',
  }));

  assert.equal(outcome.request.state, 'Withdrawn');
  assert.deepEqual(outcome.retiredRevisionIds, [REVISION]);
  assert.equal(outcome.consents[0].action, 'withdraw');
  assert.equal(outcome.consents[0].optionId, null);
  assert.equal(view.revisions[0].state, 'Withdrawn');
  assert.deepEqual(view.baseline, baselineBefore);
});

test('G3a: a client can withdraw before any offer exists', () => {
  const view = atlasProviderView();
  view.revisions = [];
  view.request.currentRevisionId = null;
  view.request.state = 'Submitted';
  const outcome = must(withdrawRequest(view, {
    requestId: REQUEST,
    actor: { accountId: CLIENT, role: 'client' },
    at: T0,
  }));
  assert.equal(outcome.request.state, 'Withdrawn');
  assert.deepEqual(outcome.consents, []);
  assert.ok(audit(view).decisions.some((d) => d.action === 'withdraw' && d.outcome === 'recorded'));
});

test('D5: withdrawal after acceptance is rejected in favor of human-reviewed cancellation', () => {
  const view = atlasProviderView();
  must(acceptOption(view, acceptInput()));
  const baselineBefore = structuredClone(view.baseline);
  const result = withdrawRequest(view, {
    requestId: REQUEST,
    revisionId: REVISION,
    actor: { accountId: CLIENT, role: 'client' },
    at: T1,
  });

  assert.equal(result.ok, false);
  if (!result.ok) assert.equal(result.error.code, 'CANCELLATION_REQUIRED');
  assert.equal(view.request.state, 'Negotiating');
  assert.equal(view.revisions[0].state, 'Accepted');
  assert.equal(view.consents.length, 1);
  assert.deepEqual(view.baseline, baselineBefore);
});

test('D5: cancellation request is documented and freezes execution during review', () => {
  const view = approvedView();
  const baselineBefore = structuredClone(view.baseline);
  const request = must(requestCancellation(view, {
    requestId: REQUEST,
    revisionId: REVISION,
    optionId: OPTION_A,
    actor: { accountId: CLIENT, role: 'client' },
    reason: 'The launch scope changed; please review cancellation.',
    at: T2,
    id: 'CANCEL-1',
  }));
  assert.deepEqual(
    {
      id: request.id,
      revisionId: request.revisionId,
      optionId: request.optionId,
      status: request.status,
      reason: request.reason,
    },
    {
      id: 'CANCEL-1',
      revisionId: REVISION,
      optionId: OPTION_A,
      status: 'PendingReview',
      reason: 'The launch scope changed; please review cancellation.',
    },
  );
  const repeated = must(requestCancellation(view, {
    requestId: REQUEST,
    revisionId: REVISION,
    optionId: OPTION_A,
    actor: { accountId: CLIENT, role: 'client' },
    reason: 'A second click.',
    at: T2,
    id: 'CANCEL-2',
  }));
  assert.equal(repeated.id, 'CANCEL-1');
  assert.equal(audit(view).cancellationRequests.length, 1);

  const authorized = assertConsentForExecution(view, {
    requestId: REQUEST,
    revisionId: REVISION,
    version: 1,
    optionId: OPTION_A,
    at: T2,
  });
  assert.equal(authorized.ok, false);
  if (!authorized.ok) assert.equal(authorized.error.code, 'CANCELLATION_REVIEW_PENDING');
  assert.deepEqual(view.baseline, baselineBefore);

  const withdrawal = withdrawRequest(view, {
    requestId: REQUEST,
    revisionId: REVISION,
    actor: { accountId: CLIENT, role: 'client' },
    at: T2,
  });
  assert.equal(withdrawal.ok, false);
  if (!withdrawal.ok) assert.equal(withdrawal.error.code, 'CANCELLATION_REQUIRED');
});

test('T12: unchanged dual consent authorizes exactly the accepted issue changes', () => {
  const view = approvedView();
  const baselineBefore = structuredClone(view.baseline);
  const authorized = must(assertConsentForExecution(view, {
    requestId: REQUEST,
    revisionId: REVISION,
    version: 1,
    optionId: OPTION_A,
    at: T2,
  }));

  assert.equal(authorized.revisionId, REVISION);
  assert.equal(authorized.version, 1);
  assert.equal(authorized.optionId, OPTION_A);
  assert.equal(authorized.clientConsentId, 'CON-CLIENT-1');
  assert.equal(authorized.providerConsentId, 'CON-PROVIDER-1');
  assert.deepEqual(authorized.issueChanges, view.revisions[0].options[0].issueChanges);
  assert.deepEqual(view.baseline, baselineBefore, 'authorization itself performs no Jira writes');
});

test('T4 F6: an estimate change after approval identifies the item, blocks writes and preserves history', () => {
  const view = approvedView();
  const baselineBefore = structuredClone(view.baseline);
  const changed = view.capacityPlan!.issues.find((i) => i.issueKey === 'AT-202')!;
  changed.remainingHours.backend = 11;

  const result = assertConsentForExecution(view, {
    requestId: REQUEST,
    revisionId: REVISION,
    version: 1,
    optionId: OPTION_A,
    at: T2,
  });

  assert.equal(result.ok, false);
  if (!result.ok) {
    assert.equal(result.error.code, 'STALE_REVISION');
    assert.ok(result.error.changes?.some(
      (c) => c.kind === 'remainingWork' && c.path.includes('AT-202') && c.path.includes('backend'),
    ));
  }
  assert.equal(view.revisions[0].state, 'Stale');
  assert.equal(view.request.state, 'Estimating');
  assert.equal(view.consents.length, 2, 'prior decisions remain for review');
  assert.deepEqual(view.baseline, baselineBefore, 'stale consent cannot write delivery issues');

  const retry = assertConsentForExecution(view, {
    requestId: REQUEST,
    revisionId: REVISION,
    optionId: OPTION_A,
    at: T2,
  });
  assert.equal(retry.ok, false);
  if (!retry.ok) assert.equal(retry.error.code, 'STALE_REVISION');
});

test('T4: release membership, status, dependency, lock, price and term changes are material', () => {
  const cases: [string, (view: ProviderRequestView) => void, string][] = [
    ['release membership', (view) => { view.baseline.issues.find((i) => i.issueKey === 'AT-202')!.fixVersionIds = ['10002']; }, 'releaseMembership'],
    ['status', (view) => { view.baseline.issues.find((i) => i.issueKey === 'AT-202')!.statusCategory = 'done'; }, 'status'],
    ['dependency', (view) => { view.baseline.issues.find((i) => i.issueKey === 'AT-202')!.dependsOn = ['AT-201']; }, 'dependency'],
    ['client lock', (view) => { view.request.clientLocks = ['D-202']; }, 'lock'],
    ['price', (view) => { view.revisions[0].options[0].customerPrice!.minor = 1; }, 'price'],
    ['delivery terms', (view) => { view.revisions[0].options[0].deliveryDate = '2026-12-24'; }, 'price'],
  ];
  for (const [name, mutate, kind] of cases) {
    const view = approvedView();
    mutate(view);
    const result = assertConsentForExecution(view, {
      requestId: REQUEST,
      revisionId: REVISION,
      optionId: OPTION_A,
      at: T2,
    });
    assert.equal(result.ok, false, name);
    if (!result.ok) {
      assert.equal(result.error.code, 'STALE_REVISION', name);
      assert.ok(result.error.changes?.some((c) => c.kind === kind), `${name}: ${JSON.stringify(result.error.changes)}`);
    }
    assert.equal(view.revisions[0].state, 'Stale', name);
  }
});

test('A6 PRD T4: the unchanged Atlas offer is blocked after the Dec 19 inputs move', () => {
  const view = approvedView();
  const plan = view.capacityPlan!;
  const changedItems: string[] = [];
  for (const effort of plan.issues) {
    const doneBeforeDec19 = (effort.schedule ?? [])
      .filter((s) => s.date < '2026-12-19')
      .reduce((sum, s) => sum + (s.hours.backend ?? 0), 0);
    if (doneBeforeDec19 > 0) changedItems.push(effort.issueKey);
    for (const skill of plan.skills) {
      const remaining = effort.remainingHours[skill];
      if (remaining !== null) {
        const done = (effort.schedule ?? [])
          .filter((s) => s.date < '2026-12-19')
          .reduce((sum, s) => sum + (s.hours[skill] ?? 0), 0);
        effort.remainingHours[skill] = Math.max(0, remaining - done);
      }
    }
  }
  assert.ok(changedItems.length > 0);
  const result = assertConsentForExecution(view, {
    requestId: REQUEST,
    revisionId: REVISION,
    optionId: OPTION_A,
    at: '2026-12-19T09:00:00-05:00',
  });
  assert.equal(result.ok, false);
  if (!result.ok) {
    assert.equal(result.error.code, 'STALE_REVISION');
    assert.ok(result.error.changes?.length);
  }
  assert.equal(view.revisions[0].state, 'Stale');
  assert.deepEqual(
    view.revisions[0].options[0].deferredDeliverableIds,
    ['D-202', 'D-204', 'D-205', 'D-206'],
    'the cheaper re-search never overwrites the accepted option',
  );
});

test('F6: explicit material invalidation freezes the revision and keeps the decision log', () => {
  const view = approvedView();
  const invalidation = must(invalidateForMaterialChange(view, {
    requestId: REQUEST,
    revisionId: REVISION,
    reason: 'Provider changed the estimate.',
    actor: { accountId: PROVIDER, role: 'provider' },
    at: T2,
  }));
  assert.deepEqual(invalidation.revisionIds, [REVISION]);
  assert.deepEqual(invalidation.invalidatedConsentIds, ['CON-CLIENT-1', 'CON-PROVIDER-1']);
  assert.equal(invalidation.requestState, 'Estimating');
  assert.equal(view.revisions[0].state, 'Stale');
  assert.equal(view.consents.length, 2);
  assert.equal(audit(view).materialChanges.length, 1);
  assert.ok(audit(view).decisions.some((d) => d.action === 'material_change'));
});

test('SRS failure visibility: decision log preserves version, actor, action, time and outcome', () => {
  const view = atlasProviderView();
  must(acceptOption(view, acceptInput({ consentId: 'CON-CLIENT-1' })));
  const rejected = acceptOption(view, acceptInput({
    optionId: 'MISSING',
    expectedRevisionState: 'Accepted',
    at: T1,
  }));
  assert.equal(rejected.ok, false);

  const entries = audit(view).decisions;
  const recorded = entries.find((d) => d.outcome === 'recorded' && d.action === 'accept');
  const failed = entries.find((d) => d.outcome === 'rejected');
  assert.ok(recorded);
  assert.equal(recorded.actorAccountId, CLIENT);
  assert.equal(recorded.role, 'client');
  assert.equal(recorded.revisionId, REVISION);
  assert.equal(recorded.version, 1);
  assert.equal(recorded.optionId, OPTION_A);
  assert.equal(recorded.at, T0);
  assert.ok(failed);
  assert.equal(failed.errorCode, 'CONFLICT');
  assert.equal(failed.version, 1);
});

test('N1: identity is checked and client/provider must be distinct accounts', () => {
  const wrongClient = atlasProviderView();
  const result = acceptOption(wrongClient, acceptInput({
    actor: { accountId: 'another-client', role: 'client' },
  }));
  assert.equal(result.ok, false);
  if (!result.ok) assert.equal(result.error.code, 'ACCESS_DENIED');
  assert.equal(wrongClient.consents.length, 0);

  const sameAccount = atlasProviderView();
  must(acceptOption(sameAccount, acceptInput()));
  const provider = confirmOption(sameAccount, confirmInput({
    actor: { accountId: CLIENT, role: 'provider' },
  }));
  assert.equal(provider.ok, false);
  if (!provider.ok) assert.equal(provider.error.code, 'ACCESS_DENIED');
  assert.equal(sameAccount.revisions[0].state, 'Accepted');
});

test('snapshots are immutable and material diffing is side-effect free until revalidation', () => {
  const view = atlasProviderView();
  must(acceptOption(view, acceptInput()));
  const snapshot = audit(view).snapshots[0];
  assert.ok(Object.isFrozen(snapshot));
  assert.throws(() => { (snapshot as { version: number }).version = 99; }, TypeError);

  const revision = view.revisions[0];
  const changes = findMaterialChanges(view, REVISION, OPTION_A, snapshot);
  assert.deepEqual(changes, []);
  assert.equal(revision.state, 'Accepted', 'a read-only diff does not freeze the offer');
});