// Consent binding for SCRUM-88 (F6, F13, T4, T12, A3, D5).
// Plain TypeScript, no Forge imports. The caller persists ProviderRequestView;
// every operation mutates that aggregate only after all guards pass.
import { randomUUID } from 'node:crypto';
import type { ApiErrorCode, ProviderRequestView } from '../shared/api.ts';
import { nextState, REQUEST_TRANSITIONS, REVISION_TRANSITIONS } from '../shared/states.ts';
import type {
  Baseline,
  CapacityPlan,
  ChangeRequest,
  Consent,
  ConsentAction,
  CounterPreferences,
  IsoDateTime,
  IssueChange,
  OfferRevision,
  RevisionState,
} from '../shared/types.ts';

export type ConsentErrorCode =
  | ApiErrorCode
  | 'CANCELLATION_REQUIRED'
  | 'CANCELLATION_REVIEW_PENDING';

export interface ConsentError {
  code: ConsentErrorCode;
  message: string;
  /** Present when stale material inputs caused the rejection (T4). */
  changes?: MaterialChange[];
}

export type ConsentResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: ConsentError };

/** Server-resolved identity, never a role selected by the caller (N1). */
export interface ConsentActor {
  accountId: string;
  role: 'client' | 'provider' | 'service';
}

export interface DecisionInput {
  requestId: string;
  revisionId: string;
  /** The revision version displayed to the actor; checked when supplied. */
  version?: number;
  optionId: string;
  expectedRevisionState: RevisionState;
  actor: ConsentActor;
  at?: IsoDateTime;
  consentId?: string;
}

export interface CounterInput {
  requestId: string;
  revisionId: string;
  version?: number;
  expectedRevisionState?: RevisionState;
  preferences: CounterPreferences;
  actor: ConsentActor;
  at?: IsoDateTime;
  consentId?: string;
}

export interface WithdrawInput {
  requestId: string;
  /** Null withdraws the request even before a revision exists. */
  revisionId?: string | null;
  actor: ConsentActor;
  at?: IsoDateTime;
  consentId?: string;
}

export interface CancellationInput {
  requestId: string;
  revisionId: string;
  optionId: string;
  actor: ConsentActor;
  reason: string;
  at?: IsoDateTime;
  id?: string;
}

export interface ExecutionConsentInput {
  requestId: string;
  revisionId: string;
  version?: number;
  optionId: string;
  at?: IsoDateTime;
}

export interface MaterialChangeInput {
  requestId: string;
  revisionId?: string;
  changes?: MaterialChange[];
  reason?: string;
  actor?: ConsentActor;
  at?: IsoDateTime;
}

export type MaterialChangeKind =
  | 'revision'
  | 'releaseMembership'
  | 'status'
  | 'dependency'
  | 'access'
  | 'remainingWork'
  | 'schedule'
  | 'lock'
  | 'capacity'
  | 'price'
  | 'terms';

export interface MaterialChange {
  path: string;
  kind: MaterialChangeKind;
  expected: unknown;
  actual: unknown;
}

/** Immutable material state captured when each party makes its decision. */
export interface ConsentSnapshot {
  consentId: string;
  revisionId: string;
  version: number;
  optionId: string;
  capturedAt: IsoDateTime;
  revision: OfferRevision;
  baseline: Baseline;
  capacityPlan: CapacityPlan | null;
  request: Pick<
    ChangeRequest,
    'desiredOutcome' | 'desiredDate' | 'clientLocks' | 'baselineVersion' | 'sourceReleaseId'
  >;
}

/** D5: after acceptance there is no automatic withdrawal, only human review. */
export interface CancellationRequest {
  id: string;
  requestId: string;
  revisionId: string;
  optionId: string;
  actorAccountId: string;
  role: 'client';
  reason: string;
  status: 'PendingReview';
  at: IsoDateTime;
}

export interface DecisionLogEntry {
  id: string;
  actorAccountId: string;
  role: ConsentActor['role'];
  requestId: string;
  revisionId: string;
  version: number | null;
  optionId: string | null;
  action: ConsentAction | 'request_cancellation' | 'material_change';
  expectedRevisionState: RevisionState | null;
  at: IsoDateTime;
  outcome: 'recorded' | 'duplicate' | 'rejected';
  errorCode?: ConsentErrorCode;
}

export interface MaterialChangeRecord {
  id: string;
  requestId: string;
  revisionIds: string[];
  at: IsoDateTime;
  actor: ConsentActor;
  reason: string;
  changes: MaterialChange[];
  invalidatedConsentIds: string[];
}

/** Optional audit state kept beside the shared provider view. */
export interface ConsentAudit {
  snapshots: ConsentSnapshot[];
  cancellationRequests: CancellationRequest[];
  decisions: DecisionLogEntry[];
  materialChanges: MaterialChangeRecord[];
}

export type ConsentView = ProviderRequestView & { consentAudit?: ConsentAudit };

export interface WithdrawalOutcome {
  request: ChangeRequest;
  consents: Consent[];
  retiredRevisionIds: string[];
}

export interface MaterialInvalidation {
  requestId: string;
  revisionIds: string[];
  requestState: ChangeRequest['state'];
  invalidatedConsentIds: string[];
  changes: MaterialChange[];
}

export interface AuthorizedChangeSet {
  requestId: string;
  revisionId: string;
  version: number;
  optionId: string;
  issueChanges: IssueChange[];
  clientConsentId: string;
  providerConsentId: string;
}

function clone<T>(value: T): T {
  return structuredClone(value);
}

function same(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== typeof b || a === null || b === null) return false;
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    return a.every((v, i) => same(v, b[i]));
  }
  if (typeof a === 'object') {
    const ao = a as Record<string, unknown>;
    const bo = b as Record<string, unknown>;
    const ak = Object.keys(ao);
    const bk = Object.keys(bo);
    if (ak.length !== bk.length) return false;
    return ak.every((k) => Object.hasOwn(bo, k) && same(ao[k], bo[k]));
  }
  return false;
}

function deepFreeze<T>(value: T): T {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value as Record<string, unknown>)) deepFreeze(child);
  }
  return value;
}

function failure<T>(code: ConsentErrorCode, message: string, changes?: MaterialChange[]): ConsentResult<T> {
  return { ok: false, error: { code, message, ...(changes ? { changes } : {}) } };
}

function auditFor(view: ProviderRequestView): ConsentAudit {
  const consentView = view as ConsentView;
  if (!consentView.consentAudit) {
    consentView.consentAudit = { snapshots: [], cancellationRequests: [], decisions: [], materialChanges: [] };
  }
  return consentView.consentAudit;
}

function atOrNow(at?: IsoDateTime): IsoDateTime {
  return at ?? new Date().toISOString();
}

function validTimestamp(at: IsoDateTime): boolean {
  return Number.isFinite(Date.parse(at));
}

function currentRevision(view: ProviderRequestView): OfferRevision | null {
  return view.revisions.find((r) => r.revisionId === view.request.currentRevisionId) ?? null;
}

function findRevision(view: ProviderRequestView, revisionId: string): OfferRevision | null {
  return view.revisions.find((r) => r.revisionId === revisionId) ?? null;
}

function actorError(
  view: ProviderRequestView,
  requestId: string,
  actor: ConsentActor,
  expectedRole: 'client' | 'provider',
): ConsentError | null {
  if (requestId !== view.request.id) {
    return { code: 'ACCESS_DENIED', message: 'Request is not available to this actor.' };
  }
  if (!actor.accountId || actor.role !== expectedRole) {
    return { code: 'ACCESS_DENIED', message: `A server-resolved ${expectedRole} identity is required.` };
  }
  if (expectedRole === 'client' && actor.accountId !== view.request.clientAccountId) {
    return { code: 'ACCESS_DENIED', message: 'This client is not a participant on the request.' };
  }
  return null;
}

function logDecision(
  view: ProviderRequestView,
  input: {
    requestId: string;
    revisionId: string;
    version?: number;
    optionId: string | null;
    expectedRevisionState: RevisionState | null;
    actor: ConsentActor;
    at: IsoDateTime;
  },
  action: DecisionLogEntry['action'],
  outcome: DecisionLogEntry['outcome'],
  errorCode?: ConsentErrorCode,
): void {
  const revision = findRevision(view, input.revisionId);
  auditFor(view).decisions.push({
    id: `DEC-${randomUUID()}`,
    actorAccountId: input.actor.accountId,
    role: input.actor.role,
    requestId: input.requestId,
    revisionId: input.revisionId,
    version: revision?.version ?? input.version ?? null,
    optionId: input.optionId,
    action,
    expectedRevisionState: input.expectedRevisionState,
    at: input.at,
    outcome,
    ...(errorCode ? { errorCode } : {}),
  });
}

function appendConsent(view: ProviderRequestView, consent: Consent): Consent {
  // Consent is append-only: freeze the stored record and return a copy.
  view.consents.push(deepFreeze(clone(consent)));
  return clone(consent);
}

function captureSnapshot(
  view: ProviderRequestView,
  consent: Consent,
  revision: OfferRevision,
  optionId: string,
): void {
  const snapshot: ConsentSnapshot = {
    consentId: consent.id,
    revisionId: revision.revisionId,
    version: revision.version,
    optionId,
    capturedAt: consent.at,
    revision: clone(revision),
    baseline: clone(view.baseline),
    capacityPlan: clone(view.capacityPlan),
    request: {
      desiredOutcome: view.request.desiredOutcome,
      desiredDate: view.request.desiredDate,
      clientLocks: clone(view.request.clientLocks),
      baselineVersion: view.request.baselineVersion,
      sourceReleaseId: view.request.sourceReleaseId,
    },
  };
  auditFor(view).snapshots.push(deepFreeze(snapshot));
}

function snapshotForConsent(
  view: ProviderRequestView,
  consent: Consent,
  revision: OfferRevision,
): ConsentSnapshot | undefined {
  const matches = (view as ConsentView).consentAudit?.snapshots.filter(
    (snapshot) => snapshot.consentId === consent.id,
  );
  const snapshot = matches?.length === 1 ? matches[0] : undefined;
  if (
    snapshot?.revisionId === revision.revisionId &&
    snapshot.version === revision.version &&
    snapshot.optionId === consent.optionId &&
    snapshot.capturedAt === consent.at
  ) return snapshot;
  return undefined;
}

function compare(out: MaterialChange[], path: string, expected: unknown, actual: unknown, kind: MaterialChangeKind): void {
  if (!same(expected, actual)) {
    out.push({ path, kind, expected: clone(expected), actual: clone(actual) });
  }
}

function compareCapacity(
  out: MaterialChange[],
  expected: CapacityPlan | null,
  actual: CapacityPlan | null,
  path: string,
): void {
  if (!expected || !actual) {
    compare(out, path, expected, actual, 'capacity');
    return;
  }
  for (const field of [
    'baselineId', 'baselineVersion', 'asOf', 'workingDays', 'skills', 'spareHours', 'rates',
    'purchasableHours', 'budgetCap', 'currency', 'providerLocks', 'requested', 'overrides',
  ] as const) {
    compare(out, `${path}.${field}`, expected[field], actual[field], 'capacity');
  }
  const issueIds = new Set([...expected.issues.map((i) => i.issueKey), ...actual.issues.map((i) => i.issueKey)]);
  for (const issueKey of issueIds) {
    const e = expected.issues.find((i) => i.issueKey === issueKey);
    const a = actual.issues.find((i) => i.issueKey === issueKey);
    const skills = new Set([
      ...Object.keys(e?.remainingHours ?? {}),
      ...Object.keys(a?.remainingHours ?? {}),
    ]);
    for (const skill of skills) {
      compare(
        out,
        `${path}.issues[${issueKey}].remainingHours[${skill}]`,
        e?.remainingHours[skill] ?? null,
        a?.remainingHours[skill] ?? null,
        'remainingWork',
      );
    }
    compare(out, `${path}.issues[${issueKey}].schedule`, e?.schedule ?? null, a?.schedule ?? null, 'schedule');
    compare(out, `${path}.issues[${issueKey}].cancellationHours`, e?.cancellationHours ?? null, a?.cancellationHours ?? null, 'capacity');
  }
}

function compareBaseline(out: MaterialChange[], expected: Baseline, actual: Baseline): void {
  for (const field of [
    'id', 'version', 'mode', 'siteId', 'projectKey', 'sourceRelease', 'laterRelease',
    'targetDate', 'timeZone', 'agreedPrice', 'deliverables',
  ] as const) {
    compare(out, `baseline.${field}`, expected[field], actual[field], 'terms');
  }
  const issueIds = new Set([...expected.issues.map((i) => i.issueKey), ...actual.issues.map((i) => i.issueKey)]);
  for (const issueKey of issueIds) {
    const e = expected.issues.find((i) => i.issueKey === issueKey);
    const a = actual.issues.find((i) => i.issueKey === issueKey);
    compare(out, `baseline.issues[${issueKey}].fixVersionIds`, e?.fixVersionIds ?? null, a?.fixVersionIds ?? null, 'releaseMembership');
    compare(out, `baseline.issues[${issueKey}].statusCategory`, e?.statusCategory ?? null, a?.statusCategory ?? null, 'status');
    compare(out, `baseline.issues[${issueKey}].dependsOn`, e?.dependsOn ?? null, a?.dependsOn ?? null, 'dependency');
    compare(out, `baseline.issues[${issueKey}].access`, e?.access ?? null, a?.access ?? null, 'access');
  }
}

function compareRequestTerms(out: MaterialChange[], expected: ConsentSnapshot['request'], actual: ChangeRequest): void {
  compare(out, 'request.desiredOutcome', expected.desiredOutcome, actual.desiredOutcome, 'terms');
  compare(out, 'request.desiredDate', expected.desiredDate, actual.desiredDate, 'terms');
  compare(out, 'request.clientLocks', expected.clientLocks, actual.clientLocks, 'lock');
  compare(out, 'request.baselineVersion', expected.baselineVersion, actual.baselineVersion, 'revision');
  compare(out, 'request.sourceReleaseId', expected.sourceReleaseId, actual.sourceReleaseId, 'terms');
}

function compareRevision(out: MaterialChange[], expected: OfferRevision, actual: OfferRevision): void {
  for (const field of [
    'revisionId', 'requestId', 'version', 'baselineId', 'baselineVersion', 'capacityPlanId',
    'decisionDay', 'modelInputs', 'currency', 'options', 'validUntil', 'createdAt',
    'publishedAt', 'supersededBy',
  ] as const) {
    compare(out, `revision.${field}`, expected[field], actual[field], field === 'options' ? 'price' : 'revision');
  }
}

/** Material state encoded in the immutable revision itself, usable without a snapshot. */
function changesAgainstRevision(
  view: ProviderRequestView,
  revision: OfferRevision,
): MaterialChange[] {
  const out: MaterialChange[] = [];
  compare(out, 'baseline.id', revision.baselineId, view.baseline.id, 'revision');
  compare(out, 'baseline.version', revision.baselineVersion, view.baseline.version, 'revision');
  compare(out, 'request.baselineVersion', revision.baselineVersion, view.request.baselineVersion, 'revision');
  compare(out, 'revision.capacityPlanId', revision.capacityPlanId, view.capacityPlan?.id ?? null, 'revision');
  compareCapacity(out, revision.modelInputs, view.capacityPlan, 'capacityPlan');
  // IssueChange.from is the accepted release membership. A move before consent
  // makes the offer stale even if the caller forgot to bump a version.
  for (const option of revision.options) {
    for (const change of option.issueChanges) {
      const issue = view.baseline.issues.find((i) => i.issueKey === change.issueKey);
      compare(
        out,
        `baseline.issues[${change.issueKey}].fixVersionIds`,
        change.from,
        issue?.fixVersionIds ?? null,
        'releaseMembership',
      );
    }
  }
  return out;
}

function dedupe(changes: MaterialChange[]): MaterialChange[] {
  const seen = new Set<string>();
  return changes.filter((c) => {
    const key = `${c.path}|${c.kind}|${JSON.stringify(c.expected)}|${JSON.stringify(c.actual)}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** Compare current state with the immutable snapshot captured at a decision. */
export function findMaterialChanges(
  view: ProviderRequestView,
  revisionId: string,
  optionId: string,
  snapshot: ConsentSnapshot | null,
): MaterialChange[] {
  const revision = findRevision(view, revisionId);
  if (!revision) {
    return [{ path: 'revision', kind: 'revision', expected: revisionId, actual: null }];
  }
  const out = changesAgainstRevision(view, revision);
  if (snapshot) {
    compareRevision(out, snapshot.revision, revision);
    compareBaseline(out, snapshot.baseline, view.baseline);
    compareCapacity(out, snapshot.capacityPlan, view.capacityPlan, 'capacityPlan');
    compareRequestTerms(out, snapshot.request, view.request);
    compare(out, 'optionId', snapshot.optionId, optionId, 'terms');
  }
  return dedupe(out);
}

function transitionRequestToReview(view: ProviderRequestView): void {
  if (view.request.state === 'Negotiating') {
    const result = nextState(REQUEST_TRANSITIONS, view.request.state, 'needs_review', 'service');
    if (result.ok) view.request.state = result.to;
  } else if (view.request.state === 'Agreed') {
    const result = nextState(REQUEST_TRANSITIONS, view.request.state, 'material_change', 'service');
    if (result.ok) view.request.state = result.to;
  }
}

function expirePublishedRevision(view: ProviderRequestView, revision: OfferRevision): void {
  const result = nextState(REVISION_TRANSITIONS, revision.state, 'expire', 'service');
  if (result.ok) revision.state = result.to;
  transitionRequestToReview(view);
}

function isExpired(revision: OfferRevision, at: IsoDateTime): boolean {
  if (!revision.validUntil) return false;
  return Date.parse(at) >= Date.parse(revision.validUntil);
}

/** Record the client's independent acceptance of one immutable option (F6). */
export function acceptOption(view: ProviderRequestView, input: DecisionInput): ConsentResult<Consent> {
  const at = atOrNow(input.at);
  const baseLog = {
    requestId: input.requestId,
    revisionId: input.revisionId,
    version: input.version,
    optionId: input.optionId,
    expectedRevisionState: input.expectedRevisionState,
    actor: input.actor,
    at,
  };
  if (!validTimestamp(at)) {
    logDecision(view, baseLog, 'accept', 'rejected', 'VALIDATION');
    return failure('VALIDATION', 'A valid decision timestamp is required.');
  }
  const identityError = actorError(view, input.requestId, input.actor, 'client');
  if (identityError) {
    logDecision(view, baseLog, 'accept', 'rejected', identityError.code);
    return { ok: false, error: identityError };
  }
  const revision = findRevision(view, input.revisionId);
  if (
    !revision ||
    revision.requestId !== view.request.id ||
    view.request.currentRevisionId !== input.revisionId ||
    revision.supersededBy !== null ||
    (input.version !== undefined && input.version !== revision.version)
  ) {
    logDecision(view, baseLog, 'accept', 'rejected', 'STALE_REVISION');
    return failure('STALE_REVISION', 'The revision or version is no longer current.');
  }
  if (revision.baselineId !== view.request.baselineId || revision.baselineVersion !== view.request.baselineVersion) {
    logDecision(view, baseLog, 'accept', 'rejected', 'STALE_REVISION');
    return failure('STALE_REVISION', 'The request baseline has changed.');
  }

  const accepts = view.consents.filter(
    (c) => c.requestId === input.requestId && c.revisionId === input.revisionId && c.action === 'accept' && c.role === 'client',
  );
  const sameDecision = accepts.find(
    (c) => c.actorAccountId === input.actor.accountId && c.optionId === input.optionId,
  );
  if (sameDecision) {
    if (revision.state === 'Accepted' || revision.state === 'Confirmed') {
      if (sameDecision.expectedRevisionState !== input.expectedRevisionState) {
        logDecision(view, baseLog, 'accept', 'rejected', 'STALE_REVISION');
        return failure('STALE_REVISION', 'The repeated decision does not match the recorded expected state.');
      }
      logDecision(view, baseLog, 'accept', 'duplicate');
      return { ok: true, data: clone(sameDecision) };
    }
    logDecision(view, baseLog, 'accept', 'rejected', 'STALE_REVISION');
    return failure('STALE_REVISION', 'The accepted revision is no longer usable.');
  }
  if (accepts.length > 0 || revision.state === 'Accepted' || revision.state === 'Confirmed') {
    logDecision(view, baseLog, 'accept', 'rejected', 'CONFLICT');
    return failure('CONFLICT', 'Another option has already won this revision.');
  }
  if (revision.state !== 'Published' || revision.state !== input.expectedRevisionState) {
    logDecision(view, baseLog, 'accept', 'rejected', 'STALE_REVISION');
    return failure(
      'STALE_REVISION',
      `Expected ${input.expectedRevisionState}, but the revision is ${revision.state}.`,
    );
  }
  if (view.request.state !== 'Negotiating') {
    logDecision(view, baseLog, 'accept', 'rejected', 'STALE_REVISION');
    return failure('STALE_REVISION', 'The request is not open for acceptance.');
  }
  if (isExpired(revision, at)) {
    expirePublishedRevision(view, revision);
    logDecision(view, baseLog, 'accept', 'rejected', 'STALE_REVISION');
    return failure('STALE_REVISION', 'The offer expired before acceptance.');
  }
  const option = revision.options.find((o) => o.optionId === input.optionId);
  if (!option) {
    logDecision(view, baseLog, 'accept', 'rejected', 'VALIDATION');
    return failure('VALIDATION', 'The option does not exist on this revision.');
  }
  if (option.customerPrice === null) {
    logDecision(view, baseLog, 'accept', 'rejected', 'VALIDATION');
    return failure('VALIDATION', 'The option has no provider-approved customer price.');
  }
  if (option.customerPrice.currency !== revision.currency) {
    logDecision(view, baseLog, 'accept', 'rejected', 'VALIDATION');
    return failure('VALIDATION', 'The option price currency does not match the revision currency.');
  }
  const materialChanges = changesAgainstRevision(view, revision);
  if (materialChanges.length > 0) {
    invalidateForMaterialChange(view, {
      requestId: view.request.id,
      revisionId: revision.revisionId,
      changes: materialChanges,
      reason: 'Material inputs changed before acceptance.',
      at,
    });
    logDecision(view, baseLog, 'accept', 'rejected', 'STALE_REVISION');
    return failure('STALE_REVISION', 'Material inputs changed; a new revision and consent are required.', materialChanges);
  }

  const transition = nextState(REVISION_TRANSITIONS, revision.state, 'accept', 'client');
  if (!transition.ok) {
    const code = transition.error === 'WRONG_ACTOR' ? 'ACCESS_DENIED' : 'INVALID_TRANSITION';
    logDecision(view, baseLog, 'accept', 'rejected', code);
    return failure(code, 'SM02 rejected client acceptance.');
  }
  const consent: Consent = {
    id: input.consentId ?? `CON-${randomUUID()}`,
    actorAccountId: input.actor.accountId,
    role: 'client',
    requestId: input.requestId,
    revisionId: input.revisionId,
    optionId: input.optionId,
    action: 'accept',
    expectedRevisionState: input.expectedRevisionState,
    at,
    counter: null,
  };
  captureSnapshot(view, consent, revision, input.optionId);
  revision.state = transition.to;
  appendConsent(view, consent);
  logDecision(view, baseLog, 'accept', 'recorded');
  return { ok: true, data: clone(consent) };
}

/** Record the provider's independent confirmation of the accepted option (F6, F14). */
export function confirmOption(view: ProviderRequestView, input: DecisionInput): ConsentResult<Consent> {
  const at = atOrNow(input.at);
  const baseLog = {
    requestId: input.requestId,
    revisionId: input.revisionId,
    version: input.version,
    optionId: input.optionId,
    expectedRevisionState: input.expectedRevisionState,
    actor: input.actor,
    at,
  };
  if (!validTimestamp(at)) {
    logDecision(view, baseLog, 'confirm', 'rejected', 'VALIDATION');
    return failure('VALIDATION', 'A valid decision timestamp is required.');
  }
  const identityError = actorError(view, input.requestId, input.actor, 'provider');
  if (identityError) {
    logDecision(view, baseLog, 'confirm', 'rejected', identityError.code);
    return { ok: false, error: identityError };
  }
  const revision = findRevision(view, input.revisionId);
  if (
    !revision ||
    revision.requestId !== view.request.id ||
    view.request.currentRevisionId !== input.revisionId ||
    revision.supersededBy !== null ||
    (input.version !== undefined && input.version !== revision.version)
  ) {
    logDecision(view, baseLog, 'confirm', 'rejected', 'STALE_REVISION');
    return failure('STALE_REVISION', 'The revision or version is no longer current.');
  }
  const clientAcceptance = view.consents.find(
    (c) => c.requestId === input.requestId && c.revisionId === input.revisionId && c.action === 'accept' && c.role === 'client',
  );
  if (!clientAcceptance) {
    logDecision(view, baseLog, 'confirm', 'rejected', 'INVALID_TRANSITION');
    return failure('INVALID_TRANSITION', 'The client must accept the option before provider confirmation.');
  }
  const pendingCancellation = auditFor(view).cancellationRequests.find(
    (c) => c.requestId === input.requestId && c.revisionId === input.revisionId && c.status === 'PendingReview',
  );
  if (pendingCancellation) {
    logDecision(view, baseLog, 'confirm', 'rejected', 'CANCELLATION_REVIEW_PENDING');
    return failure(
      'CANCELLATION_REVIEW_PENDING',
      'Provider confirmation is frozen while the cancellation request awaits human review (D5).',
    );
  }
  if (clientAcceptance.actorAccountId === input.actor.accountId) {
    logDecision(view, baseLog, 'confirm', 'rejected', 'ACCESS_DENIED');
    return failure('ACCESS_DENIED', 'Client and provider must be distinct accounts.');
  }
  const confirmations = view.consents.filter(
    (c) => c.requestId === input.requestId && c.revisionId === input.revisionId && c.action === 'confirm' && c.role === 'provider',
  );
  const sameDecision = confirmations.find(
    (c) => c.actorAccountId === input.actor.accountId && c.optionId === input.optionId,
  );
  if (sameDecision) {
    if (revision.state === 'Confirmed') {
      if (sameDecision.expectedRevisionState !== input.expectedRevisionState) {
        logDecision(view, baseLog, 'confirm', 'rejected', 'STALE_REVISION');
        return failure('STALE_REVISION', 'The repeated decision does not match the recorded expected state.');
      }
      logDecision(view, baseLog, 'confirm', 'duplicate');
      return { ok: true, data: clone(sameDecision) };
    }
    logDecision(view, baseLog, 'confirm', 'rejected', 'STALE_REVISION');
    return failure('STALE_REVISION', 'The confirmed revision is no longer usable.');
  }
  if (confirmations.length > 0) {
    logDecision(view, baseLog, 'confirm', 'rejected', 'CONFLICT');
    return failure('CONFLICT', 'Another provider confirmation already won this revision.');
  }
  if (clientAcceptance.optionId !== input.optionId) {
    logDecision(view, baseLog, 'confirm', 'rejected', 'CONFLICT');
    return failure('CONFLICT', 'Provider confirmation must bind the client-accepted option.');
  }
  if (revision.state !== 'Accepted' || input.expectedRevisionState !== revision.state) {
    logDecision(view, baseLog, 'confirm', 'rejected', 'STALE_REVISION');
    return failure(
      'STALE_REVISION',
      `Expected ${input.expectedRevisionState}, but the revision is ${revision.state}.`,
    );
  }
  if (view.request.state !== 'Negotiating') {
    logDecision(view, baseLog, 'confirm', 'rejected', 'STALE_REVISION');
    return failure('STALE_REVISION', 'The request is not awaiting provider confirmation.');
  }
  const snapshot = snapshotForConsent(view, clientAcceptance, revision);
  if (!snapshot) {
    logDecision(view, baseLog, 'confirm', 'rejected', 'STALE_REVISION');
    return failure('STALE_REVISION', 'The saved client consent snapshot is missing or does not match.');
  }
  const materialChanges = findMaterialChanges(view, revision.revisionId, input.optionId, snapshot);
  if (materialChanges.length > 0) {
    invalidateForMaterialChange(view, {
      requestId: view.request.id,
      revisionId: revision.revisionId,
      changes: materialChanges,
      reason: 'Material inputs changed between acceptance and confirmation.',
      actor: input.actor,
      at,
    });
    logDecision(view, baseLog, 'confirm', 'rejected', 'STALE_REVISION');
    return failure('STALE_REVISION', 'Material inputs changed; a new revision and consent are required.', materialChanges);
  }

  const revisionTransition = nextState(REVISION_TRANSITIONS, revision.state, 'confirm', 'provider');
  const requestTransition = nextState(REQUEST_TRANSITIONS, view.request.state, 'agree', 'provider');
  if (!revisionTransition.ok || !requestTransition.ok) {
    logDecision(view, baseLog, 'confirm', 'rejected', 'INVALID_TRANSITION');
    return failure('INVALID_TRANSITION', 'SM01/SM02 rejected provider confirmation.');
  }
  const consent: Consent = {
    id: input.consentId ?? `CON-${randomUUID()}`,
    actorAccountId: input.actor.accountId,
    role: 'provider',
    requestId: input.requestId,
    revisionId: input.revisionId,
    optionId: input.optionId,
    action: 'confirm',
    expectedRevisionState: input.expectedRevisionState,
    at,
    counter: null,
  };
  captureSnapshot(view, consent, revision, input.optionId);
  revision.state = revisionTransition.to;
  view.request.state = requestTransition.to;
  appendConsent(view, consent);
  logDecision(view, baseLog, 'confirm', 'recorded');
  return { ok: true, data: clone(consent) };
}

/** A counter retires the published revision and returns the request to review (F13). */
export function counterOption(view: ProviderRequestView, input: CounterInput): ConsentResult<Consent> {
  const at = atOrNow(input.at);
  const expectedState = input.expectedRevisionState ?? 'Published';
  const baseLog = {
    requestId: input.requestId,
    revisionId: input.revisionId,
    version: input.version,
    optionId: null,
    expectedRevisionState: expectedState,
    actor: input.actor,
    at,
  };
  if (!validTimestamp(at)) {
    logDecision(view, baseLog, 'counter', 'rejected', 'VALIDATION');
    return failure('VALIDATION', 'A valid decision timestamp is required.');
  }
  const identityError = actorError(view, input.requestId, input.actor, 'client');
  if (identityError) {
    logDecision(view, baseLog, 'counter', 'rejected', identityError.code);
    return { ok: false, error: identityError };
  }
  const revision = findRevision(view, input.revisionId);
  if (
    !revision ||
    revision.requestId !== view.request.id ||
    view.request.currentRevisionId !== input.revisionId ||
    revision.supersededBy !== null ||
    (input.version !== undefined && input.version !== revision.version)
  ) {
    logDecision(view, baseLog, 'counter', 'rejected', 'STALE_REVISION');
    return failure('STALE_REVISION', 'The revision or version is no longer current.');
  }
  const existing = view.consents.find(
    (c) => c.requestId === input.requestId && c.revisionId === input.revisionId && c.action === 'counter' &&
      c.actorAccountId === input.actor.accountId,
  );
  if (existing) {
    if (revision.state === 'Countered' && existing.expectedRevisionState === expectedState) {
      logDecision(view, baseLog, 'counter', 'duplicate');
      return { ok: true, data: clone(existing) };
    }
    logDecision(view, baseLog, 'counter', 'rejected', 'STALE_REVISION');
    return failure('STALE_REVISION', 'The countered revision is no longer usable.');
  }
  if (revision.state !== 'Published' || expectedState !== revision.state || view.request.state !== 'Negotiating') {
    logDecision(view, baseLog, 'counter', 'rejected', 'INVALID_TRANSITION');
    return failure('INVALID_TRANSITION', 'A counter is allowed only before acceptance.');
  }
  const revisionTransition = nextState(REVISION_TRANSITIONS, revision.state, 'counter', 'client');
  const requestTransition = nextState(REQUEST_TRANSITIONS, view.request.state, 'needs_review', 'service');
  if (!revisionTransition.ok || !requestTransition.ok) {
    logDecision(view, baseLog, 'counter', 'rejected', 'INVALID_TRANSITION');
    return failure('INVALID_TRANSITION', 'SM01/SM02 rejected the counter.');
  }
  const consent: Consent = {
    id: input.consentId ?? `CON-${randomUUID()}`,
    actorAccountId: input.actor.accountId,
    role: 'client',
    requestId: input.requestId,
    revisionId: input.revisionId,
    optionId: null,
    action: 'counter',
    expectedRevisionState: expectedState,
    at,
    counter: clone(input.preferences),
  };
  revision.state = revisionTransition.to;
  view.request.state = requestTransition.to;
  appendConsent(view, consent);
  logDecision(view, baseLog, 'counter', 'recorded');
  return { ok: true, data: clone(consent) };
}

/**
 * Withdraw before acceptance. After acceptance this returns
 * CANCELLATION_REQUIRED; D5 permits only a human-reviewed cancellation request.
 */
export function withdrawRequest(view: ProviderRequestView, input: WithdrawInput): ConsentResult<WithdrawalOutcome> {
  const at = atOrNow(input.at);
  const baseLog = {
    requestId: input.requestId,
    revisionId: input.revisionId ?? view.request.currentRevisionId ?? '',
    optionId: null,
    expectedRevisionState: null,
    actor: input.actor,
    at,
  };
  if (!validTimestamp(at)) {
    logDecision(view, baseLog, 'withdraw', 'rejected', 'VALIDATION');
    return failure('VALIDATION', 'A valid decision timestamp is required.');
  }
  const identityError = actorError(view, input.requestId, input.actor, 'client');
  if (identityError) {
    logDecision(view, baseLog, 'withdraw', 'rejected', identityError.code);
    return { ok: false, error: identityError };
  }
  if (view.request.state === 'Withdrawn') {
    const existing = view.consents.filter(
      (c) => c.requestId === input.requestId && c.action === 'withdraw' && c.actorAccountId === input.actor.accountId,
    );
    const recorded = auditFor(view).decisions.some(
      (d) => d.requestId === input.requestId && d.action === 'withdraw' && d.outcome === 'recorded' &&
        d.actorAccountId === input.actor.accountId,
    );
    if (existing.length > 0 || recorded) {
      logDecision(view, baseLog, 'withdraw', 'duplicate');
      return {
        ok: true,
        data: {
          request: clone(view.request),
          consents: clone(existing),
          retiredRevisionIds: existing.map((c) => c.revisionId),
        },
      };
    }
  }
  const accepted = view.consents.some(
    (c) => c.requestId === input.requestId && c.action === 'accept' && c.role === 'client',
  );
  const acceptedRevision = view.revisions.some(
    (r) => r.requestId === input.requestId && (r.state === 'Accepted' || r.state === 'Confirmed'),
  );
  if (accepted || acceptedRevision || view.request.state === 'Agreed') {
    logDecision(view, baseLog, 'withdraw', 'rejected', 'CANCELLATION_REQUIRED');
    return failure(
      'CANCELLATION_REQUIRED',
      'After acceptance, submit a cancellation request for human review; automatic withdrawal is blocked (D5).',
    );
  }
  const requestTransition = nextState(REQUEST_TRANSITIONS, view.request.state, 'withdraw', 'client');
  if (!requestTransition.ok) {
    logDecision(view, baseLog, 'withdraw', 'rejected', 'INVALID_TRANSITION');
    return failure('INVALID_TRANSITION', 'SM01 does not allow withdrawal from this request state.');
  }

  const openRevisions = view.revisions.filter(
    (r) => r.requestId === input.requestId && r.state === 'Published',
  );
  const retiredRevisionIds: string[] = [];
  const consents: Consent[] = [];
  for (const revision of openRevisions) {
    const transition = nextState(REVISION_TRANSITIONS, revision.state, 'withdraw', 'client');
    if (!transition.ok) continue;
    revision.state = transition.to;
    retiredRevisionIds.push(revision.revisionId);
    const consent: Consent = {
      id: openRevisions.length === 1 && input.consentId ? input.consentId : `CON-${randomUUID()}`,
      actorAccountId: input.actor.accountId,
      role: 'client',
      requestId: input.requestId,
      revisionId: revision.revisionId,
      optionId: null,
      action: 'withdraw',
      expectedRevisionState: 'Published',
      at,
      counter: null,
    };
    appendConsent(view, consent);
    consents.push(clone(consent));
  }
  // A request with no published offer still has a decision-log entry.
  if (consents.length === 0) {
    logDecision(view, baseLog, 'withdraw', 'recorded');
  }
  view.request.state = requestTransition.to;
  return { ok: true, data: { request: clone(view.request), consents, retiredRevisionIds } };
}

/** D5: document a cancellation request and freeze execution while review is pending. */
export function requestCancellation(
  view: ProviderRequestView,
  input: CancellationInput,
): ConsentResult<CancellationRequest> {
  const at = atOrNow(input.at);
  const baseLog = {
    requestId: input.requestId,
    revisionId: input.revisionId,
    optionId: input.optionId,
    expectedRevisionState: null,
    actor: input.actor,
    at,
  };
  if (!validTimestamp(at) || !input.reason?.trim()) {
    logDecision(view, baseLog, 'request_cancellation', 'rejected', 'VALIDATION');
    return failure('VALIDATION', 'A timestamp and a documented cancellation reason are required.');
  }
  const identityError = actorError(view, input.requestId, input.actor, 'client');
  if (identityError) {
    logDecision(view, baseLog, 'request_cancellation', 'rejected', identityError.code);
    return { ok: false, error: identityError };
  }
  const revision = findRevision(view, input.revisionId);
  if (!revision || view.request.currentRevisionId !== input.revisionId) {
    logDecision(view, baseLog, 'request_cancellation', 'rejected', 'STALE_REVISION');
    return failure('STALE_REVISION', 'The revision is no longer current.');
  }
  const acceptance = view.consents.find(
    (c) => c.requestId === input.requestId && c.revisionId === input.revisionId && c.action === 'accept' &&
      c.role === 'client' && c.optionId === input.optionId && c.actorAccountId === input.actor.accountId,
  );
  if (!acceptance || (revision.state !== 'Accepted' && revision.state !== 'Confirmed')) {
    logDecision(view, baseLog, 'request_cancellation', 'rejected', 'INVALID_TRANSITION');
    return failure('INVALID_TRANSITION', 'Cancellation review is available only after acceptance.');
  }
  const existing = auditFor(view).cancellationRequests.find(
    (c) => c.requestId === input.requestId && c.revisionId === input.revisionId && c.optionId === input.optionId &&
      c.actorAccountId === input.actor.accountId && c.status === 'PendingReview',
  );
  if (existing) {
    logDecision(view, baseLog, 'request_cancellation', 'duplicate');
    return { ok: true, data: clone(existing) };
  }
  const request: CancellationRequest = {
    id: input.id ?? `CANCEL-${randomUUID()}`,
    requestId: input.requestId,
    revisionId: input.revisionId,
    optionId: input.optionId,
    actorAccountId: input.actor.accountId,
    role: 'client',
    reason: input.reason.trim(),
    status: 'PendingReview',
    at,
  };
  auditFor(view).cancellationRequests.push(request);
  logDecision(view, baseLog, 'request_cancellation', 'recorded');
  return { ok: true, data: clone(request) };
}

/** Mark every affected usable revision Stale while preserving its decision history. */
export function invalidateForMaterialChange(
  view: ProviderRequestView,
  input: MaterialChangeInput,
): ConsentResult<MaterialInvalidation> {
  if (input.requestId !== view.request.id) {
    return failure('ACCESS_DENIED', 'Request is not available.');
  }
  const at = atOrNow(input.at);
  if (!validTimestamp(at)) return failure('VALIDATION', 'A valid timestamp is required.');
  const revisions = input.revisionId
    ? [findRevision(view, input.revisionId)].filter((r): r is OfferRevision => r !== null)
    : view.revisions.filter((r) => r.requestId === input.requestId);
  if (input.revisionId && revisions.length === 0) {
    return failure('STALE_REVISION', 'The revision is not current.');
  }
  const changes = input.changes ?? (input.revisionId
    ? findMaterialChanges(view, input.revisionId, revisions[0].options[0]?.optionId ?? '', null)
    : []);
  const revisionIds: string[] = [];
  const invalidatedConsentIds: string[] = [];
  for (const revision of revisions) {
    if (revision.state !== 'Published' && revision.state !== 'Accepted' && revision.state !== 'Confirmed') continue;
    const transition = nextState(REVISION_TRANSITIONS, revision.state, 'material_change', 'service');
    if (!transition.ok) continue;
    revision.state = transition.to;
    revisionIds.push(revision.revisionId);
    for (const consent of view.consents) {
      if (consent.revisionId === revision.revisionId && (consent.action === 'accept' || consent.action === 'confirm')) {
        invalidatedConsentIds.push(consent.id);
      }
    }
  }
  transitionRequestToReview(view);
  const actor = input.actor ?? { accountId: 'service', role: 'service' };
  auditFor(view).materialChanges.push({
    id: `MAT-${randomUUID()}`,
    requestId: input.requestId,
    revisionIds,
    at,
    actor,
    reason: input.reason ?? 'Material inputs changed.',
    changes: clone(changes),
    invalidatedConsentIds,
  });
  logDecision(
    view,
    {
      requestId: input.requestId,
      revisionId: input.revisionId ?? revisionIds[0] ?? view.request.currentRevisionId ?? '',
      optionId: null,
      expectedRevisionState: null,
      actor,
      at,
    },
    'material_change',
    'recorded',
  );
  return {
    ok: true,
    data: {
      requestId: input.requestId,
      revisionIds,
      requestState: view.request.state,
      invalidatedConsentIds,
      changes: clone(changes),
    },
  };
}

/**
 * Revalidate both independent decisions immediately before any Jira write.
 * Stale, one-sided, superseded, withdrawn or cancelled consent cannot authorize
 * the change set. No delivery issue is touched by this function.
 */
export function assertConsentForExecution(
  view: ProviderRequestView,
  input: ExecutionConsentInput,
): ConsentResult<AuthorizedChangeSet> {
  if (input.requestId !== view.request.id) return failure('ACCESS_DENIED', 'Request is not available.');
  const revision = findRevision(view, input.revisionId);
  if (
    !revision ||
    revision.requestId !== view.request.id ||
    view.request.currentRevisionId !== input.revisionId ||
    revision.supersededBy !== null ||
    (input.version !== undefined && input.version !== revision.version)
  ) {
    return failure('STALE_REVISION', 'The revision or version is no longer current.');
  }
  if (revision.state !== 'Confirmed') {
    return failure('STALE_REVISION', `The revision is ${revision.state}, not Confirmed.`);
  }
  if (view.request.state !== 'Agreed') {
    return failure('STALE_REVISION', `The request is ${view.request.state}, not Agreed.`);
  }
  const pendingCancellation = auditFor(view).cancellationRequests.find(
    (c) => c.requestId === input.requestId && c.revisionId === input.revisionId && c.status === 'PendingReview',
  );
  if (pendingCancellation) {
    return failure(
      'CANCELLATION_REVIEW_PENDING',
      'Execution is frozen while the cancellation request awaits human review (D5).',
    );
  }
  const accepts = view.consents.filter(
    (c) => c.requestId === input.requestId && c.revisionId === input.revisionId && c.action === 'accept' &&
      c.role === 'client' && c.optionId === input.optionId,
  );
  const confirmations = view.consents.filter(
    (c) => c.requestId === input.requestId && c.revisionId === input.revisionId && c.action === 'confirm' &&
      c.role === 'provider' && c.optionId === input.optionId,
  );
  const client = accepts.at(-1);
  const provider = confirmations.at(-1);
  if (!client || !provider) {
    return failure('INVALID_TRANSITION', 'Both client acceptance and provider confirmation are required.');
  }
  const conflictingAcceptance = view.consents.some(
    (c) => c.requestId === input.requestId && c.revisionId === input.revisionId && c.action === 'accept' &&
      c.role === 'client' && c.optionId !== input.optionId,
  );
  const conflictingConfirmation = view.consents.some(
    (c) => c.requestId === input.requestId && c.revisionId === input.revisionId && c.action === 'confirm' &&
      c.role === 'provider' && c.optionId !== input.optionId,
  );
  if (conflictingAcceptance || conflictingConfirmation) {
    return failure('CONFLICT', 'The revision contains decisions for more than one option.');
  }
  if (client.actorAccountId !== view.request.clientAccountId) {
    return failure('ACCESS_DENIED', 'The recorded client is not a participant on the request.');
  }
  if (client.actorAccountId === provider.actorAccountId) {
    return failure('ACCESS_DENIED', 'Client and provider must be distinct accounts.');
  }
  if (client.expectedRevisionState !== 'Published' || provider.expectedRevisionState !== 'Accepted') {
    return failure('STALE_REVISION', 'The recorded expected states do not match the consent path.');
  }
  const clientIndex = view.consents.indexOf(client);
  const providerIndex = view.consents.indexOf(provider);
  const laterRetirement = view.consents.some(
    (c, i) => i > Math.max(clientIndex, providerIndex) && c.revisionId === input.revisionId &&
      (c.action === 'counter' || c.action === 'withdraw'),
  );
  if (laterRetirement) return failure('STALE_REVISION', 'A later counter or withdrawal retired the offer.');
  const option = revision.options.find((o) => o.optionId === input.optionId);
  if (!option) return failure('VALIDATION', 'The accepted option is not on this revision.');

  const clientSnapshot = snapshotForConsent(view, client, revision);
  const providerSnapshot = snapshotForConsent(view, provider, revision);
  if (!clientSnapshot || !providerSnapshot) {
    return failure('STALE_REVISION', 'Both matching consent snapshots are required before writes.');
  }
  const changes = dedupe([
    ...findMaterialChanges(view, revision.revisionId, input.optionId, clientSnapshot),
    ...findMaterialChanges(view, revision.revisionId, input.optionId, providerSnapshot),
  ]);
  if (changes.length > 0) {
    invalidateForMaterialChange(view, {
      requestId: input.requestId,
      revisionId: input.revisionId,
      changes,
      reason: 'Material inputs changed before execution.',
      at: input.at,
    });
    return failure('STALE_REVISION', 'Material inputs changed; new consent is required before writes.', changes);
  }
  return {
    ok: true,
    data: {
      requestId: input.requestId,
      revisionId: input.revisionId,
      version: revision.version,
      optionId: input.optionId,
      issueChanges: clone(option.issueChanges),
      clientConsentId: client.id,
      providerConsentId: provider.id,
    },
  };
}

export { currentRevision };