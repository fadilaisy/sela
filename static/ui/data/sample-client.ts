// In-memory SelaClient for sample mode (SRS A01, T8). Built on the Atlas fixture,
// the solver and the consent module; no network and no Jira. Each client owns a
// private copy of the sample, so a reload or a new client resets it, unless it is
// given a SampleStore: then every client on that store shares one sample server
// (SCRUM-92, provider and client apps side by side, see shared-sample.ts).
import type { ApiErrorCode, ApiResult, ProviderRequestView } from '../../../src/shared/api.ts';
import { toClientView } from '../../../src/shared/redact.ts';
import { createSampleWriter } from '../../../src/shared/sample-mode.ts';
import { nextState, REQUEST_TRANSITIONS, REVISION_TRANSITIONS } from '../../../src/shared/states.ts';
import type {
  ChangeRequest,
  Execution,
  IssueChange,
  OfferOption,
  OfferRevision,
  SkillHours,
} from '../../../src/shared/types.ts';
import { atlasProviderView } from '../../../src/fixtures/atlas.ts';
import {
  acceptOption,
  assertConsentForExecution,
  confirmOption,
  counterOption,
  findMaterialChanges,
  invalidateForMaterialChange,
  requestCancellation,
  withdrawRequest,
  type ConsentActor,
  type ConsentResult,
} from '../../../src/consent/index.ts';
import { solve } from '../../../src/solver/solver.ts';
import type { Plan } from '../../../src/solver/types.ts';
import type {
  SampleControls,
  SampleScenario,
  SelaClient,
  UiOperationInput,
  UiOperationName,
  UiOperationOutput,
} from './contract.ts';
import { clientLockedIssues, currentRevision, deliverableForIssue, issueName, moneyFromMajor, solverInputFor } from './model.ts';
import type { SampleOperation, SampleSnapshot, SampleStore } from './shared-sample.ts';

export const SAMPLE_PROVIDER: ConsentActor = { accountId: 'sample-provider-freelancer', role: 'provider' };
export const SAMPLE_CLIENT: ConsentActor = { accountId: 'sample-client-maya', role: 'client' };
/** The Atlas walkthrough happens on the morning of Dec 19 (PRD T1, A6). */
export const SAMPLE_START = '2026-12-19T09:00:00-05:00';

export interface SampleClientOptions {
  scenario?: SampleScenario;
  /** Start of the sample clock. Every write moves it one minute forward. */
  start?: string;
  /**
   * Sample "today" (YYYY-MM-DD): the clock starts at noon of that day. With a shared
   * store that already holds a sample, the shared clock moves forward to it (never back).
   */
  today?: string;
  /** Shared sample server. Without it the client keeps a private copy. */
  store?: SampleStore;
  /** Discard what the store holds and seed the scenario again. */
  reset?: boolean;
}

/** Noon of `today` in the sample's zone, after the fixture's Dec 18 morning offer. */
export function sampleStartFor(today: string): string {
  return `${today}T12:00:00${SAMPLE_START.slice(-6)}`;
}

/** Read-only operations: they never change the sample, so they are not saved or logged. */
const READS = new Set<string>(['provider.getWorkspace', 'client.getRequest']);
const LOG_LIMIT = 200;
const newEpoch = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

type Handler<K extends UiOperationName> = (
  input: UiOperationInput<K>,
) => ApiResult<UiOperationOutput<K>> | Promise<ApiResult<UiOperationOutput<K>>>;

const ok = <T>(data: T): ApiResult<T> => ({ ok: true, data });
const fail = <T>(code: ApiErrorCode, message: string): ApiResult<T> => ({ ok: false, error: { code, message } });
const fromConsent = <T, U>(r: ConsentResult<T>, map: (t: T) => U): ApiResult<U> => {
  if (r.ok) return ok(map(r.data));
  // Consent-only codes map to the closest shared code.
  const code: ApiErrorCode = r.error.code === 'CANCELLATION_REQUIRED' || r.error.code === 'CANCELLATION_REVIEW_PENDING'
    ? 'INVALID_TRANSITION'
    : r.error.code;
  return fail(code, r.error.message);
};

/** ISO time at a fixed UTC offset in minutes, e.g. -300 for America/New_York in December. */
function isoAt(ms: number, offsetMinutes: number): string {
  const local = new Date(ms + offsetMinutes * 60_000).toISOString().slice(0, 19);
  const sign = offsetMinutes < 0 ? '-' : '+';
  const abs = Math.abs(offsetMinutes);
  return `${local}${sign}${String(Math.floor(abs / 60)).padStart(2, '0')}:${String(abs % 60).padStart(2, '0')}`;
}

function offsetOf(iso: string): number {
  const m = /([+-])(\d\d):(\d\d)$/.exec(iso);
  if (!m) return 0;
  return (m[1] === '-' ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3]));
}

function scenarioView(scenario: SampleScenario): ProviderRequestView {
  // JSON copy: the fixture shares one CapacityPlan object between the view and
  // revision 1's modelInputs; a live store keeps them separate, so must we.
  const view: ProviderRequestView = JSON.parse(JSON.stringify(atlasProviderView()));
  const plans = [view.capacityPlan!, ...view.revisions.map((r) => r.modelInputs)];
  if (scenario === 'money-hidden') {
    for (const p of plans) p.rates = { backend: null, frontend: { currency: 'USD', minor: 10000 } };
  }
  if (scenario === 'dates-hidden') {
    for (const p of plans) p.workingDays = null;
  }
  if (scenario === 'waiting') {
    // Request received, provider still estimating: no offer for the client yet.
    view.request.state = 'Estimating';
    view.request.currentRevisionId = null;
    view.revisions = [];
  }
  if (scenario === 'expired') {
    // The Dec 18 offer had an explicit expiry at the end of Dec 18; the sample clock is Dec 19.
    view.revisions[0].validUntil = '2026-12-18T23:59:59-05:00';
  }
  return view;
}

const sumHours = (h: SkillHours) => Object.values(h).reduce<number>((a, b) => a + (b ?? 0), 0);

export function createSampleClient(opts: SampleClientOptions = {}): SelaClient {
  const scenario = opts.scenario ?? 'atlas';
  const store = opts.store;
  const startIso = opts.start ?? (opts.today ? sampleStartFor(opts.today) : SAMPLE_START);
  let view = scenarioView(scenario);
  const offset = offsetOf(startIso);
  let clockMs = Date.parse(startIso);
  const now = () => isoAt(clockMs, offset);
  const tick = () => {
    clockMs += 60_000;
    return now();
  };
  let staffed = new Set<string>();
  let executions = new Map<string, Execution>();
  const calls: UiOperationName[] = [];
  let writes = 0;
  /** 'stale' scenario: Jira changes while the client is deciding, just before the first decision arrives. */
  let staleBeforeDecision = scenario === 'stale';
  let log: SampleOperation[] = [];
  let epoch = newEpoch();
  let seq = 0;

  /** Fresh scenario state, as on a first load. */
  function seed(): void {
    view = scenarioView(scenario);
    clockMs = Date.parse(startIso);
    staffed = new Set();
    executions = new Map();
    writes = 0;
    staleBeforeDecision = scenario === 'stale';
    log = [];
    epoch = newEpoch();
    seq = 0;
  }

  function adopt(s: SampleSnapshot): void {
    view = s.view;
    clockMs = s.clockMs;
    staffed = new Set(s.staffed);
    executions = new Map(s.executions);
    writes = s.writes;
    staleBeforeDecision = s.staleBeforeDecision;
    log = s.log;
    epoch = s.epoch;
    seq = s.seq;
  }

  /** Reads what another client on the store wrote since this one last looked. */
  function pull(): void {
    const s = store?.load();
    if (s && s.seed.scenario === scenario && (s.epoch !== epoch || s.seq !== seq)) adopt(s);
  }

  function push(): void {
    if (!store) return;
    seq += 1;
    store.save({
      v: 1,
      epoch,
      seq,
      seed: { scenario, today: opts.today ?? null },
      clockMs,
      view,
      staffed: [...staffed],
      executions: [...executions],
      writes,
      staleBeforeDecision,
      log,
    });
  }

  function record(op: string, okResult: boolean): void {
    log = [...log, { op, at: now(), ok: okResult }].slice(-LOG_LIMIT);
  }
  const jiraChangesWhileDeciding = () => {
    if (!staleBeforeDecision) return;
    staleBeforeDecision = false;
    editEstimate('AT-201', 'backend', 30);
  };

  const denied = <T>(): ApiResult<T> => fail('ACCESS_DENIED', 'You are not on the Atlas project team.');
  const known = (requestId: string) => scenario !== 'denied' && requestId === view.request.id;
  const clone = <T>(v: T): T => structuredClone(v);

  function setRequestState(event: Parameters<typeof nextState>[2], actor: 'provider' | 'service'): boolean {
    const r = nextState(REQUEST_TRANSITIONS, view.request.state, event as never, actor);
    if (r.ok) view.request.state = r.to as ChangeRequest['state'];
    return r.ok;
  }

  function buildOption(
    plan: Plan,
    label: string,
    flags: { capacityOnly: boolean; scoped: boolean },
    customerPrice: OfferOption['customerPrice'],
  ): OfferOption {
    const { baseline, capacityPlan } = view;
    const requested = capacityPlan!.requested.issueKey;
    const reqSnap = baseline.issues.find((i) => i.issueKey === requested);
    const addRequested: IssueChange = {
      issueKey: requested,
      field: 'fixVersions',
      from: [...(reqSnap?.fixVersionIds ?? [])],
      to: [baseline.sourceRelease.id],
    };
    const moves: IssueChange[] = plan.deferred.map((issueKey) => ({
      issueKey,
      field: 'fixVersions',
      from: [...(baseline.issues.find((i) => i.issueKey === issueKey)?.fixVersionIds ?? [])],
      to: [baseline.laterRelease.id],
    }));
    const names = plan.deferred.map((k) => issueName(view, k));
    const list = names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names[0];
    return {
      optionId: '',
      label,
      addedDeliverableIds: [deliverableForIssue(view, requested)?.id].filter((x): x is string => !!x),
      deferredDeliverableIds: plan.deferred
        .map((k) => deliverableForIssue(view, k)?.id)
        .filter((x): x is string => !!x),
      issueChanges: [addRequested, ...moves],
      recoveredHours: { ...plan.recovered },
      spareHoursUsed: Object.fromEntries(capacityPlan!.skills.map((s) => [s, capacityPlan!.spareHours[s] ?? null])),
      remainingDeficit: { ...plan.shortfall },
      addedCost: moneyFromMajor(plan.addedCost, capacityPlan!.currency),
      capacityOnly: flags.capacityOnly,
      scoped: flags.scoped,
      customerPrice,
      deliveryDate: baseline.targetDate,
      assumptions: names.length ? [`${list} move${names.length > 1 ? '' : 's'} to the ${baseline.laterRelease.name} release.`] : [],
      exceptions: [],
    };
  }

  const handlers: { [K in UiOperationName]: Handler<K> } = {
    'provider.getWorkspace': ({ requestId }) => (known(requestId) ? ok(clone(view)) : denied()),

    'provider.beginReview': ({ requestId }) => {
      if (!known(requestId)) return denied();
      if (!setRequestState('begin_review', 'provider')) return fail('INVALID_TRANSITION', `Request is ${view.request.state}`);
      tick();
      return ok(clone(view.request));
    },

    'provider.saveDraft': (input) => {
      if (!known(input.requestId)) return denied();
      if (!view.capacityPlan) return fail('VALIDATION', 'There is no capacity plan to price this draft.');
      if (!input.options.length || input.options.length > 3) return fail('VALIDATION', 'A draft needs one to three options.');
      if (input.options.some(({ customerPrice }) => customerPrice &&
        (customerPrice.currency !== view.capacityPlan!.currency || !Number.isSafeInteger(customerPrice.minor) || customerPrice.minor < 0 || customerPrice.minor > 99_999_999_999))) {
        return fail('VALIDATION', 'Set a valid price below one billion in the quote currency.');
      }
      const active = currentRevision(view);
      if (view.execution || view.request.state === 'Agreed' || view.request.state === 'Resolved' || view.request.state === 'Withdrawn' ||
        active?.state === 'Accepted' || active?.state === 'Confirmed') {
        return fail('INVALID_TRANSITION', 'This request can no longer take a new offer.');
      }
      if (input.validUntil !== null && !Number.isFinite(Date.parse(input.validUntil))) {
        return fail('VALIDATION', 'Offer expiry is not a valid time.');
      }
      const solverInput = solverInputFor(view, input.providerLocks);
      let day;
      try {
        day = solve(solverInput, input.decisionDay);
      } catch (e) {
        return fail('VALIDATION', (e as Error).message);
      }
      const plans: Plan[] = [];
      for (const o of input.options) {
        const want = [...o.deferredIssueKeys].sort().join(',');
        const plan = day.alternatives.find((p) => p.deferred.join(',') === want);
        if (!plan) return fail('VALIDATION', `"${o.label}" is not a valid option on ${input.decisionDay} any more. Search again.`);
        plans.push(plan);
      }
      const at = tick();
      const existing = view.revisions.find((r) => r.state === 'Draft');
      const version = existing?.version ?? Math.max(0, ...view.revisions.map((r) => r.version)) + 1;
      const revisionId = existing?.revisionId ?? `REV-${view.request.id.replace(/^REQ-/, '').replace(/-\d+$/, '')}-${version}`;
      const revision: OfferRevision = {
        revisionId,
        requestId: view.request.id,
        version,
        state: 'Draft',
        baselineId: view.baseline.id,
        baselineVersion: view.baseline.version,
        capacityPlanId: view.capacityPlan.id,
        decisionDay: input.decisionDay,
        modelInputs: { ...clone(view.capacityPlan), providerLocks: [...input.providerLocks] },
        currency: view.capacityPlan.currency,
        options: plans.map((plan, i) => ({
          ...buildOption(plan, input.options[i].label, day, input.options[i].customerPrice),
          optionId: `OPT-${revisionId.replace(/^REV-/, '')}-${String.fromCharCode(65 + i)}`,
        })),
        validUntil: input.validUntil,
        createdAt: at,
        publishedAt: null,
        supersededBy: null,
        internalNotes: [],
      };
      if (existing) view.revisions[view.revisions.indexOf(existing)] = revision;
      else view.revisions.push(revision);
      return ok(clone(revision));
    },

    'provider.publishRevision': ({ requestId, revisionId }) => {
      if (!known(requestId)) return denied();
      const revision = view.revisions.find((r) => r.revisionId === revisionId);
      if (!revision || revision.state !== 'Draft') return fail('STALE_REVISION', 'Only a draft can be published.');
      if (revision.options.some((o) => o.customerPrice === null)) {
        return fail('VALIDATION', 'Set a customer price for every option before publishing.');
      }
      if (revision.validUntil && Date.parse(revision.validUntil) <= clockMs) {
        return fail('VALIDATION', 'The offer would already be expired.');
      }
      const active = currentRevision(view);
      if (view.execution || view.request.state === 'Agreed' || view.request.state === 'Resolved' || view.request.state === 'Withdrawn' ||
        active?.state === 'Accepted' || active?.state === 'Confirmed') {
        return fail('INVALID_TRANSITION', 'This request can no longer take a new offer.');
      }
      const protectedIssues = clientLockedIssues(view);
      if (revision.options.some((o) => o.issueChanges.some((c) => protectedIssues.has(c.issueKey) && c.to.includes(view.baseline.laterRelease.id)))) {
        return fail('STALE_REVISION', 'The client protected a feature in this draft. Refresh the forecast and review a new option.');
      }
      const changes = findMaterialChanges(view, revision.revisionId, revision.options[0].optionId, null)
        .filter((c) => !c.path.startsWith('capacityPlan.providerLocks'));
      if (changes.length) return fail('STALE_REVISION', 'Jira changed since this draft was priced. Search again.');
      const at = tick();
      // Publishing replaces the open offer (P3: "Publishing withdraws the Dec 18 offer").
      const previous = currentRevision(view);
      if (previous && previous.revisionId !== revision.revisionId) {
        if (previous.state === 'Published') previous.state = 'Withdrawn';
        previous.supersededBy = revision.revisionId;
      }
      if (view.request.state === 'Estimating') setRequestState('publish', 'provider');
      const t = nextState(REVISION_TRANSITIONS, revision.state, 'publish', 'provider');
      if (!t.ok) return fail('INVALID_TRANSITION', 'SM02 rejected publish.');
      revision.state = t.to;
      revision.publishedAt = at;
      view.capacityPlan!.providerLocks = [...revision.modelInputs.providerLocks];
      view.request.currentRevisionId = revision.revisionId;
      return ok(clone(revision));
    },

    'provider.confirmStaffing': ({ requestId, revisionId, optionId }) => {
      if (!known(requestId)) return denied();
      staffed.add(`${revisionId}/${optionId}`);
      return ok({ staffingConfirmed: true as const });
    },

    'provider.confirmOption': (input) => {
      if (!known(input.requestId)) return denied();
      return fromConsent(confirmOption(view, { ...input, actor: SAMPLE_PROVIDER, at: tick() }), (c) => c);
    },

    'provider.applyChangeSet': async ({ requestId, revisionId, optionId, operationId }) => {
      if (!known(requestId)) return denied();
      const prior = executions.get(operationId);
      if (prior) {
        return prior.optionId === optionId && prior.revisionId === revisionId
          ? ok(clone(prior))
          : fail('DUPLICATE_OPERATION', 'This operation id was already used for another option.');
      }
      const auth = assertConsentForExecution(view, { requestId, revisionId, optionId, at: now() });
      if (!auth.ok) return fromConsent(auth, () => null as never);
      const revision = view.revisions.find((r) => r.revisionId === revisionId)!;
      const option = revision.options.find((o) => o.optionId === optionId)!;
      // Sample writes go to a private copy (SRS A01); the live writer is never referenced.
      const writer = createSampleWriter(view.baseline);
      const startedAt = tick();
      const results: Execution['attempts'][number]['results'] = [];
      for (const change of auth.data.issueChanges) {
        const r = await writer.applyIssueChange(change);
        writes++;
        results.push({ issueKey: r.issueKey, outcome: r.outcome, message: r.message });
      }
      const readAt = tick();
      const after = writer.issues();
      const observed = auth.data.issueChanges.map((c) => {
        const issue = after.find((i) => i.issueKey === c.issueKey);
        const ids = issue ? issue.fixVersionIds : null;
        return { issueKey: c.issueKey, observedFixVersionIds: ids, matches: ids ? ids.join() === c.to.join() : null, readAt };
      });
      const staffingConfirmed = staffed.has(`${revisionId}/${optionId}`) || sumHours(option.remainingDeficit) === 0;
      const allMatch = observed.every((o) => o.matches === true);
      const execution: Execution = {
        operationId,
        mode: 'sample',
        requestId,
        revisionId,
        optionId,
        state: allMatch ? (staffingConfirmed ? 'Verified' : 'Checking') : observed.some((o) => o.matches) ? 'Partial' : 'Failed',
        expectedChanges: auth.data.issueChanges,
        observed,
        attempts: [{ attempt: 1, startedAt, results }],
        outstandingDeficit: staffingConfirmed
          ? Object.fromEntries(Object.keys(option.remainingDeficit).map((s) => [s, 0]))
          : { ...option.remainingDeficit },
        staffingConfirmed,
      };
      view.baseline.issues = after;
      view.execution = execution;
      if (execution.state === 'Verified') setRequestState('verified', 'service');
      executions.set(operationId, execution);
      return ok(clone(execution));
    },

    'client.getRequest': ({ requestId }) => (known(requestId) ? ok(toClientView(view)) : denied()),


    'client.submitRequest': () => fail('VALIDATION', 'The provider sample has one request already; submit from the client portal.'),

    'client.acceptOption': (input) => {
      if (!known(input.requestId)) return denied();
      jiraChangesWhileDeciding();
      return fromConsent(acceptOption(view, { ...input, actor: SAMPLE_CLIENT, at: tick() }), () => toClientView(view));
    },

    'client.counter': (input) => {
      if (!known(input.requestId)) return denied();
      jiraChangesWhileDeciding();
      return fromConsent(counterOption(view, { ...input, actor: SAMPLE_CLIENT, at: tick() }), () => toClientView(view));
    },

    'client.withdraw': (input) => {
      if (!known(input.requestId)) return denied();
      return fromConsent(withdrawRequest(view, { ...input, actor: SAMPLE_CLIENT, at: tick() }), () => toClientView(view));
    },

    'client.requestCancellation': (input) => {
      if (!known(input.requestId)) return denied();
      return fromConsent(requestCancellation(view, { ...input, actor: SAMPLE_CLIENT, at: tick() }), (c) => ({
        cancellationId: c.id,
        status: c.status,
      }));
    },
  };

  function editEstimate(issueKey: string, skill: string, hours: number): void {
    const effort = view.capacityPlan?.issues.find((i) => i.issueKey === issueKey);
    if (!effort) return;
    effort.remainingHours[skill] = hours;
    const at = tick();
    // What Sela's change watcher does on a material Jira edit (SRS A05, PRD A07).
    const revision = currentRevision(view);
    if (!revision || !['Published', 'Accepted', 'Confirmed'].includes(revision.state)) return;
    const changes = findMaterialChanges(view, revision.revisionId, revision.options[0].optionId, null);
    if (changes.length) {
      invalidateForMaterialChange(view, {
        requestId: view.request.id,
        revisionId: revision.revisionId,
        changes,
        reason: `Estimate for ${issueKey} edited in Jira`,
        at,
      });
    }
  }

  async function actAsProvider(step: 'confirm' | 'apply'): Promise<ApiResult<unknown>> {
    const revision = currentRevision(view);
    const accept = revision && view.consents.find((c) => c.revisionId === revision.revisionId && c.action === 'accept');
    if (!revision || !accept?.optionId) return fail('INVALID_TRANSITION', 'There is no accepted option to act on.');
    const ids = { requestId: view.request.id, revisionId: revision.revisionId, optionId: accept.optionId };
    if (step === 'confirm') {
      return handlers['provider.confirmOption']({ ...ids, expectedRevisionState: 'Accepted' });
    }
    handlers['provider.confirmStaffing'](ids);
    return handlers['provider.applyChangeSet']({ ...ids, operationId: `OP-SAMPLE-${revision.revisionId}-${accept.optionId}` });
  }

  /**
   * Shared sample only: the client's Protect toggle saves the feature as a client lock
   * on the request, standing in for the locks a request form sends (client.submitRequest
   * clientLocks), so the provider sees it before any counter. Refused once accepted.
   */
  function setClientLock(deliverableId: string, on: boolean): boolean {
    const d = view.baseline.deliverables.find((x) => x.id === deliverableId && x.releaseId === view.baseline.sourceRelease.id);
    const rev = currentRevision(view);
    if (!d || view.execution || (rev && ['Accepted', 'Confirmed'].includes(rev.state)) || view.request.state === 'Withdrawn') return false;
    const has = view.request.clientLocks.includes(deliverableId);
    if (has === on) return true;
    view.request.clientLocks = on ? [...view.request.clientLocks, deliverableId] : view.request.clientLocks.filter((x) => x !== deliverableId);
    tick();
    return true;
  }

  /** Runs one change on the shared sample: read the latest state, change it, save and log it. */
  async function shared<T>(name: string, run: () => T | Promise<T>, isOk: (t: T) => boolean): Promise<T> {
    await ready;
    pull();
    const result = await run();
    record(name, isOk(result));
    push();
    return result;
  }

  const sample: SampleControls = {
    scenario,
    shared: !!store,
    get calls() {
      return [...calls];
    },
    get writes() {
      return writes;
    },
    get operations() {
      return [...log];
    },
    editEstimate(issueKey, skill, hours) {
      if (!store) {
        editEstimate(issueKey, skill, hours);
        return;
      }
      // Synchronous for callers: a shared store is synchronous too.
      pull();
      editEstimate(issueKey, skill, hours);
      record('sample.editEstimate', true);
      push();
    },
    actAsProvider: (step) => shared(`sample.actAsProvider.${step}`, () => actAsProvider(step), (r) => r.ok),
    ...(store
      ? {
          setClientLock: (deliverableId: string, on: boolean) => shared('sample.protect', () => setClientLock(deliverableId, on), (r) => r),
          async reset() {
            seed();
            ready = setUp().then(push);
            await ready;
          },
          subscribe(listener: (kind: 'change' | 'reset') => void) {
            return store.subscribe(() => {
              const before = epoch;
              pull();
              listener(epoch !== before ? 'reset' : 'change');
            });
          },
        }
      : {}),
  };
  /** Brings the sample to the scenario's starting state through the same operations a user would run. */
  async function setUp(): Promise<void> {
    if (scenario === 'two-options') publishTwoOptions();
    if (scenario === 'accepted' || scenario === 'confirmed' || scenario === 'verified') {
      const rev = view.revisions[0];
      const r = acceptOption(view, {
        requestId: view.request.id,
        revisionId: rev.revisionId,
        version: rev.version,
        optionId: rev.options[0].optionId,
        expectedRevisionState: 'Published',
        actor: SAMPLE_CLIENT,
        at: tick(),
      });
      if (!r.ok) throw new Error(`Sample set-up failed: ${r.error.message}`);
    }
    if (scenario === 'confirmed' || scenario === 'verified') {
      const r = await actAsProvider('confirm');
      if (!r.ok) throw new Error(`Sample set-up failed: ${r.error.message}`);
    }
    if (scenario === 'verified') {
      const r = await actAsProvider('apply');
      if (!r.ok) throw new Error(`Sample set-up failed: ${r.error.message}`);
    }
  }

  /** Dec 19 offer with two choices, priced by the provider, answer by Dec 20. */
  function publishTwoOptions(): void {
    const locks = view.capacityPlan!.providerLocks;
    const day = solve(solverInputFor(view, locks), '2026-12-19');
    const plans = day.alternatives.slice(0, 2);
    // Customer prices are the provider's decision (D4), not the internal cost.
    const prices = [20000, 45000];
    const draft = handlers['provider.saveDraft']({
      requestId: view.request.id,
      decisionDay: '2026-12-19',
      providerLocks: [...locks],
      validUntil: '2026-12-20T23:59:59-05:00',
      options: plans.map((p, i) => ({
        label: `Move ${p.deferred.length} features to ${view.baseline.laterRelease.name}`,
        deferredIssueKeys: p.deferred,
        customerPrice: { currency: view.capacityPlan!.currency, minor: prices[i] ?? 20000 },
      })),
    }) as ApiResult<OfferRevision>;
    if (!draft.ok) throw new Error(`Sample set-up failed: ${draft.error.message}`);
    const published = handlers['provider.publishRevision']({ requestId: view.request.id, revisionId: draft.data.revisionId }) as ApiResult<OfferRevision>;
    if (!published.ok) throw new Error(`Sample set-up failed: ${published.error.message}`);
  }

  /** Joins the sample the store already holds, or seeds the scenario (and saves it for the others). */
  function start(): Promise<void> {
    const stored = store && !opts.reset ? store.load() : null;
    if (stored && stored.seed.scenario === scenario) {
      adopt(stored);
      // ?today= moves the shared clock forward to that day; it never runs backwards over saved records.
      const target = opts.today ? Date.parse(sampleStartFor(opts.today)) : NaN;
      if (target > clockMs) {
        clockMs = target;
        record('sample.today', true);
        push();
      }
      return Promise.resolve();
    }
    return setUp().then(push);
  }

  let ready = start();

  return {
    mode: 'sample',
    defaultRequestId: scenario === 'empty' ? null : view.request.id,
    now,
    async invoke<K extends UiOperationName>(op: K, input: UiOperationInput<K>) {
      await ready;
      pull();
      calls.push(op);
      const handler = handlers[op] as Handler<K> | undefined;
      if (!handler) return fail<UiOperationOutput<K>>('VALIDATION', `Unknown operation ${String(op)}`);
      const result = await handler(clone(input));
      if (store && !READS.has(op)) {
        record(op, result.ok);
        push();
      }
      return result;
    },
    sample,
  };
}