import { test } from 'node:test';
import assert from 'node:assert/strict';
import { atlasProviderView } from '../src/fixtures/atlas.ts';
import {
  acceptOption,
  assertConsentForExecution,
  confirmOption,
  counterOption,
  requestCancellation,
  withdrawRequest,
  type ConsentResult,
  type ConsentView,
  type DecisionInput,
} from '../src/consent/index.ts';

const REQUEST = 'REQ-ATLAS-1';
const REVISION = 'REV-ATLAS-1';
const OPTION_A = 'OPT-ATLAS-1-A';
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

function approvedView() {
  const view = atlasProviderView();
  must(acceptOption(view, acceptInput({ consentId: 'CON-CLIENT-1' })));
  must(confirmOption(view, confirmInput({ consentId: 'CON-PROVIDER-1' })));
  return view;
}
test('T12: a repeated decision must still match the expected state it recorded', () => {
  const accepted = atlasProviderView();
  must(acceptOption(accepted, acceptInput()));
  const repeated = acceptOption(accepted, acceptInput({ expectedRevisionState: 'Accepted', at: T1 }));
  assert.equal(repeated.ok, false);
  if (!repeated.ok) assert.equal(repeated.error.code, 'STALE_REVISION');
  assert.equal(accepted.consents.length, 1);

  const confirmed = approvedView();
  const providerRetry = confirmOption(confirmed, confirmInput({ expectedRevisionState: 'Confirmed', at: T2 }));
  assert.equal(providerRetry.ok, false);
  if (!providerRetry.ok) assert.equal(providerRetry.error.code, 'STALE_REVISION');
  assert.equal(confirmed.consents.length, 2);
});

test('T12: repeated counter and withdrawal clicks are idempotent', () => {
  const countered = atlasProviderView();
  const counterInput = {
    requestId: REQUEST,
    revisionId: REVISION,
    version: 1,
    expectedRevisionState: 'Published' as const,
    preferences: { addLocks: [], budget: null, laterDate: null, note: null },
    actor: { accountId: CLIENT, role: 'client' as const },
    at: T0,
    consentId: 'CON-COUNTER-1',
  };
  const firstCounter = must(counterOption(countered, counterInput));
  const secondCounter = must(counterOption(countered, { ...counterInput, consentId: 'CON-COUNTER-2', at: T1 }));
  assert.equal(secondCounter.id, firstCounter.id);
  assert.equal(countered.consents.filter((c) => c.action === 'counter').length, 1);

  const withdrawn = atlasProviderView();
  const withdrawInput = {
    requestId: REQUEST,
    revisionId: REVISION,
    actor: { accountId: CLIENT, role: 'client' as const },
    at: T0,
    consentId: 'CON-WITHDRAW-1',
  };
  const firstWithdrawal = must(withdrawRequest(withdrawn, withdrawInput));
  const secondWithdrawal = must(withdrawRequest(withdrawn, { ...withdrawInput, consentId: 'CON-WITHDRAW-2', at: T1 }));
  assert.deepEqual(secondWithdrawal.retiredRevisionIds, firstWithdrawal.retiredRevisionIds);
  assert.equal(withdrawn.consents.filter((c) => c.action === 'withdraw').length, 1);
});

test('D5: cancellation requested after client acceptance also freezes provider confirmation', () => {
  const view = atlasProviderView();
  must(acceptOption(view, acceptInput()));
  must(requestCancellation(view, {
    requestId: REQUEST,
    revisionId: REVISION,
    optionId: OPTION_A,
    actor: { accountId: CLIENT, role: 'client' },
    reason: 'Need to stop before provider confirmation.',
    at: T1,
  }));
  const confirmation = confirmOption(view, confirmInput({ at: T2 }));
  assert.equal(confirmation.ok, false);
  if (!confirmation.ok) assert.equal(confirmation.error.code, 'CANCELLATION_REVIEW_PENDING');
  assert.equal(view.revisions[0].state, 'Accepted');
  assert.equal(view.request.state, 'Negotiating');
  assert.equal(view.consents.length, 1);
});

test('T4: material change between acceptance and provider confirmation blocks confirmation', () => {
  const view = atlasProviderView();
  must(acceptOption(view, acceptInput()));
  view.capacityPlan!.issues.find((i) => i.issueKey === 'AT-202')!.remainingHours.backend = 11;

  const confirmation = confirmOption(view, confirmInput());
  assert.equal(confirmation.ok, false);
  if (!confirmation.ok) {
    assert.equal(confirmation.error.code, 'STALE_REVISION');
    assert.ok(confirmation.error.changes?.some((c) => c.path.includes('AT-202')));
  }
  assert.equal(view.revisions[0].state, 'Stale');
  assert.equal(view.request.state, 'Estimating');
  assert.equal(view.consents.length, 1, 'client decision is retained after invalidation');
});

test('F6 G4: one-sided approval cannot authorize execution', () => {
  const view = atlasProviderView();
  must(acceptOption(view, acceptInput()));
  view.revisions[0].state = 'Confirmed';
  view.request.state = 'Agreed';
  const result = assertConsentForExecution(view, {
    requestId: REQUEST,
    revisionId: REVISION,
    optionId: OPTION_A,
    at: T1,
  });
  assert.equal(result.ok, false);
  if (!result.ok) assert.equal(result.error.code, 'INVALID_TRANSITION');
});

test('G4 N4: unusable or superseded revisions cannot authorize execution after approval', () => {
  for (const state of ['Stale', 'Withdrawn', 'Countered', 'Expired'] as const) {
    const view = approvedView();
    view.revisions[0].state = state;
    const result = assertConsentForExecution(view, {
      requestId: REQUEST,
      revisionId: REVISION,
      optionId: OPTION_A,
      at: T2,
    });
    assert.equal(result.ok, false, state);
    if (!result.ok) assert.equal(result.error.code, 'STALE_REVISION', state);
  }

  const superseded = approvedView();
  superseded.revisions[0].supersededBy = 'REV-ATLAS-2';
  const result = assertConsentForExecution(superseded, {
    requestId: REQUEST,
    revisionId: REVISION,
    optionId: OPTION_A,
    at: T2,
  });
  assert.equal(result.ok, false);
  if (!result.ok) assert.equal(result.error.code, 'STALE_REVISION');
});

test('confirmation requires the saved evidence for client consent', () => {
  const view = atlasProviderView() as ConsentView;
  must(acceptOption(view, acceptInput()));
  view.consentAudit!.snapshots.length = 0;

  const result = confirmOption(view, confirmInput());
  assert.equal(result.ok, false);
  if (!result.ok) assert.equal(result.error.code, 'STALE_REVISION');
  assert.equal(view.request.state, 'Negotiating');
});

test('execution requires saved evidence for each consent', () => {
  for (const missing of ['CON-CLIENT-1', 'CON-PROVIDER-1']) {
    const view = approvedView() as ConsentView;
    view.consentAudit!.snapshots = view.consentAudit!.snapshots.filter((s) => s.consentId !== missing);

    const result = assertConsentForExecution(view, {
      requestId: REQUEST,
      revisionId: REVISION,
      optionId: OPTION_A,
      at: T2,
    });
    assert.equal(result.ok, false, missing);
    if (!result.ok) assert.equal(result.error.code, 'STALE_REVISION');
  }
});

test('execution rechecks the date anchoring the remaining capacity estimate', () => {
  const view = approvedView();
  view.capacityPlan!.asOf = '2026-12-16';

  const result = assertConsentForExecution(view, {
    requestId: REQUEST,
    revisionId: REVISION,
    optionId: OPTION_A,
    at: T2,
  });
  assert.equal(result.ok, false);
  if (!result.ok) {
    assert.equal(result.error.code, 'STALE_REVISION');
    assert.ok(result.error.changes?.some((change) => change.path === 'capacityPlan.asOf'));
  }
});
