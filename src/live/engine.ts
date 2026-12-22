// Live operations for the Forge resolver. Plain TypeScript; Forge APIs are
// injected (src/index.ts), so every rule here is unit tested.
//
// N1 on every call, before any record or Jira data:
// 1. The calling module type decides the role surface: provider.* only from the
//    Jira project page, client.* only from the JSM portal request view.
// 2. accountId, project key and portal request key come from the Forge runtime
//    context. Nothing in the payload can set them.
// 3. Provider: Jira must report Browse and Administer Projects for the acting
//    user in the page's project (src/access/provider.ts isProvider).
//    Client: the acting user must be the reporter of the portal request, and the
//    request id in the payload must be that portal request.
// 4. Records are bound to one provider project; another project sees ACCESS_DENIED.
//
// Writes on one request are serialised with a storage lock; the consent module
// rejects stale revisions and versions (N4), so a slower second writer fails
// with STALE_REVISION or CONFLICT instead of overwriting the first.
import type { ApiErrorCode, ApiResult, ProviderRequestView } from '../shared/api.ts';
import { toClientView } from '../shared/redact.ts';
import { nextState, REQUEST_TRANSITIONS, REVISION_TRANSITIONS } from '../shared/states.ts';
import type { ChangeRequest, CounterPreferences, Execution, IssueChange, OfferOption, OfferRevision, SkillHours } from '../shared/types.ts';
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
} from '../consent/index.ts';
import { solve } from '../solver/solver.ts';
import type { Plan } from '../solver/types.ts';
import { isProvider } from '../access/provider.ts';
import { currentRevision, deliverableForIssue, issueName, moneyFromMajor, solverInputFor } from '../../static/ui/data/model.ts';
import { buildLiveSnapshot, jiraChanged } from './baseline.ts';
import { expectOk, ISSUE_FIELDS, JiraError, jqlString, parseIssue, searchAll, type JiraAppReads, type JiraUserCalls } from './jira.ts';
import { LockBusyError, type AuditEntry, type LiveRecord, type Store } from './store.ts';

export interface CallerContext {
  accountId: string | null;
  siteId: string;
  /** Forge resolver context extension.type. */
  moduleType: string | null;
  /** jira:projectPage: the page's project key. */
  projectKey: string | null;
  /** jiraServiceManagement:portalRequestDetail: the portal request's issue key. */
  portalRequestKey: string | null;
}

export interface EngineDeps {
  store: Store;
  app: JiraAppReads;
  user: JiraUserCalls;
  now?: () => number;
}

export const PROVIDER_MODULE_TYPE = 'jira:projectPage';
export const CLIENT_MODULE_TYPE = 'jiraServiceManagement:portalRequestDetail';

type R<T = unknown> = ApiResult<T>;
const ok = <T>(data: T): R<T> => ({ ok: true, data });
const fail = <T = never>(code: ApiErrorCode, message: string): R<T> => ({ ok: false, error: { code, message } });
const denied = <T = never>(message = 'You do not have access to this Sela request.'): R<T> => fail('ACCESS_DENIED', message);
const fromConsent = <T, U>(r: ConsentResult<T>, map: (t: T) => U): R<U> => {
  if (r.ok) return ok(map(r.data));
  const code: ApiErrorCode =
    r.error.code === 'CANCELLATION_REQUIRED' || r.error.code === 'CANCELLATION_REVIEW_PENDING' ? 'INVALID_TRANSITION' : r.error.code;
  return fail(code, r.error.message);
};
const sumHours = (h: SkillHours) => Object.values(h).reduce<number>((a, b) => a + (b ?? 0), 0);
const sorted = (a: string[]) => [...a].sort().join(',');

type Payload = Record<string, unknown>;
const asPayload = (p: unknown): Payload => (p && typeof p === 'object' && !Array.isArray(p) ? (p as Payload) : {});
const str = (v: unknown) => (typeof v === 'string' && v.length > 0 && v.length < 200 ? v : null);

/** Client counter preferences, validated field by field (a counter never carries a write). */
function counterPreferences(raw: unknown, currency: string): CounterPreferences {
  const p = asPayload(raw);
  const budget = asPayload(p.budget);
  return {
    addLocks: Array.isArray(p.addLocks) ? p.addLocks.filter((x): x is string => typeof x === 'string').slice(0, 50) : [],
    budget: typeof budget.minor === 'number' && Number.isInteger(budget.minor) && budget.minor >= 0 ? { currency, minor: budget.minor } : null,
    laterDate: typeof p.laterDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(p.laterDate) ? p.laterDate : null,
    note: typeof p.note === 'string' ? p.note.slice(0, 2000) : null,
  };
}

/** Operations that never change a record (still refresh from Jira and expire offers). */
const READS = new Set(['provider.getWorkspace', 'provider.listRequests', 'provider.getSeq', 'client.getRequest', 'client.getSeq']);

export function createEngine(deps: EngineDeps) {
  const nowMs = deps.now ?? (() => Date.now());
  const nowIso = () => new Date(nowMs()).toISOString();
  const { store } = deps;

  // ---------- identity ----------

  async function providerActor(ctx: CallerContext): Promise<R<ConsentActor & { projectKey: string }>> {
    if (ctx.moduleType !== PROVIDER_MODULE_TYPE) return denied('Provider actions are only available on the Sela project page.');
    if (!ctx.accountId || !ctx.projectKey) return denied('Open Sela from a Jira project page while signed in.');
    const res = await deps.user.getMyPermissions(ctx.projectKey, ['BROWSE_PROJECTS', 'ADMINISTER_PROJECTS']);
    if (res.status !== 200) return denied('Jira did not confirm your project permissions.');
    const perms = (res.body as { permissions?: Record<string, { havePermission?: boolean }> })?.permissions ?? {};
    const provider = isProvider({
      BROWSE_PROJECTS: perms.BROWSE_PROJECTS?.havePermission ?? null,
      ADMINISTER_PROJECTS: perms.ADMINISTER_PROJECTS?.havePermission ?? null,
    });
    if (!provider) return denied('Only project administrators of this project can act as the Sela provider.');
    return ok({ accountId: ctx.accountId, role: 'provider', projectKey: ctx.projectKey });
  }

  function clientCaller(ctx: CallerContext, requestId: unknown): R<{ accountId: string; requestKey: string }> {
    if (ctx.moduleType !== CLIENT_MODULE_TYPE) return denied('Client actions are only available on the customer portal request.');
    if (!ctx.accountId || !ctx.portalRequestKey) return denied('Open this request from the customer portal while signed in.');
    // The portal page decides which request this is; a payload cannot point elsewhere (F10).
    if (requestId !== undefined && requestId !== ctx.portalRequestKey) return denied();
    return ok({ accountId: ctx.accountId, requestKey: ctx.portalRequestKey });
  }

  // ---------- record helpers ----------

  function audit(rec: LiveRecord, e: Omit<AuditEntry, 'at'>): void {
    rec.audit.push({ at: nowIso(), ...e });
  }

  function setRequestState(view: ProviderRequestView, event: string, actor: 'provider' | 'service' | 'client'): boolean {
    const r = nextState(REQUEST_TRANSITIONS, view.request.state, event as never, actor as never);
    if (r.ok) view.request.state = r.to as ChangeRequest['state'];
    return r.ok;
  }

  /** Expires a published offer past its validUntil (SRS A04). Returns true when it changed. */
  function sweepExpiry(rec: LiveRecord): boolean {
    const rev = currentRevision(rec.view);
    if (!rev || rev.state !== 'Published' || !rev.validUntil || Date.parse(rev.validUntil) > nowMs()) return false;
    const t = nextState(REVISION_TRANSITIONS, rev.state, 'expire', 'service');
    if (!t.ok) return false;
    rev.state = t.to;
    if (rec.view.request.state === 'Negotiating') setRequestState(rec.view, 'needs_review', 'service');
    audit(rec, { op: 'service.expire', role: 'service', accountId: 'sela', ok: true, code: null, detail: `${rev.revisionId} expired at ${rev.validUntil}` });
    return true;
  }

  /**
   * Re-reads Jira and, on a material change, bumps the baseline version and marks
   * any open offer stale (SRS A05). Skipped once Sela has applied the agreed change.
   */
  async function refresh(rec: LiveRecord): Promise<boolean> {
    const v = rec.view;
    if (v.execution || v.request.state === 'Withdrawn' || v.request.state === 'Resolved' || !v.capacityPlan) return false;
    const fresh = await buildLiveSnapshot(deps.app, {
      siteId: v.baseline.siteId,
      projectKey: rec.providerProjectKey,
      requestId: rec.portalIssueKey,
      requestedIssueKey: rec.requestedIssueKey,
      nowMs: nowMs(),
      frozen: {
        asOf: v.capacityPlan.asOf,
        workingDays: v.capacityPlan.workingDays,
        providerLocks: v.capacityPlan.providerLocks,
        releases: { sourceId: v.baseline.sourceRelease.id, laterId: v.baseline.laterRelease.id },
      },
    });
    const changes = jiraChanged({ baseline: v.baseline, capacityPlan: v.capacityPlan }, fresh);
    if (!changes.length) return false;
    const version = v.baseline.version + 1;
    v.baseline = { ...fresh.baseline, id: v.baseline.id, version, agreedPrice: v.baseline.agreedPrice };
    v.capacityPlan = { ...fresh.capacityPlan, id: v.capacityPlan.id, baselineVersion: version, overrides: v.capacityPlan.overrides };
    audit(rec, { op: 'service.jiraChanged', role: 'service', accountId: 'sela', ok: true, code: null, detail: changes.slice(0, 10).join('; ') });
    const rev = currentRevision(v);
    if (rev && ['Published', 'Accepted', 'Confirmed'].includes(rev.state)) {
      const material = findMaterialChanges(v, rev.revisionId, rev.options[0].optionId, null);
      if (material.length) {
        invalidateForMaterialChange(v, { requestId: v.request.id, revisionId: rev.revisionId, changes: material, reason: `Jira changed: ${changes[0]}`, at: nowIso() });
      }
    }
    return true;
  }

  /** Loads a record, refreshes it from Jira, expires offers, runs `fn` and saves when anything changed. */
  async function mutate<T>(requestId: string, op: string, role: 'provider' | 'client', accountId: string, fn: (rec: LiveRecord) => Promise<R<T>> | R<T>, check: (rec: LiveRecord) => boolean): Promise<R<T>> {
    try {
      return await store.withLock(requestId, async () => {
        const rec = await store.getRecord(requestId);
        if (!rec || !check(rec)) return denied<T>();
        let dirty = await refresh(rec);
        dirty = sweepExpiry(rec) || dirty;
        const result = await fn(rec);
        const write = !READS.has(op);
        if (write) audit(rec, { op, role, accountId, ok: result.ok, code: result.ok ? null : result.error.code, detail: result.ok ? null : result.error.message });
        if (dirty || write) await store.saveRecord(rec);
        return result;
      });
    } catch (e) {
      if (e instanceof LockBusyError) return fail<T>('CONFLICT', e.message);
      if (e instanceof JiraError) return fail<T>(e.status === 403 || e.status === 404 ? 'ACCESS_DENIED' : 'VALIDATION', e.message);
      throw e;
    }
  }

  // ---------- intake (client opens a portal request the first time) ----------

  async function findRequestedIssue(providerProjectKey: string, portalKey: string, linked: string[], summary: string): Promise<string | null> {
    const inProject = linked.filter((k) => k.startsWith(`${providerProjectKey}-`));
    if (inProject.length) return inProject[0];
    const words = summary.replace(/[^\p{L}\p{N} ]/gu, ' ').trim();
    if (!words) return null;
    const hits = await searchAll(deps.app, `project = "${providerProjectKey}" AND fixVersion is EMPTY AND summary ~ ${jqlString(words)} ORDER BY created DESC`, ISSUE_FIELDS, 20);
    const exact = hits.find((h) => h.summary.trim().toLowerCase() === summary.trim().toLowerCase());
    void portalKey;
    return (exact ?? hits[0])?.key ?? null;
  }

  async function intake(requestKey: string, accountId: string): Promise<R<LiveRecord>> {
    const config = await store.getConfig();
    if (!config) return fail('VALIDATION', 'Your provider has not opened Sela in Jira yet. Please check back soon.');
    const portal = parseIssue(expectOk(await deps.app.getIssue(requestKey, ISSUE_FIELDS), `request ${requestKey}`));
    if (portal.reporterAccountId !== accountId) return denied();
    const requestedIssueKey = await findRequestedIssue(config.providerProjectKey, requestKey, portal.linked, portal.summary);
    if (!requestedIssueKey) {
      return fail('VALIDATION', `Your provider has not planned "${portal.summary}" in Jira yet. Please check back soon.`);
    }
    const snap = await buildLiveSnapshot(deps.app, {
      siteId: 'site',
      projectKey: config.providerProjectKey,
      requestId: requestKey,
      requestedIssueKey,
      nowMs: nowMs(),
    });
    const at = nowIso();
    const request: ChangeRequest = {
      id: requestKey,
      mode: 'live',
      siteId: snap.baseline.siteId,
      projectKey: config.providerProjectKey,
      baselineId: snap.baseline.id,
      baselineVersion: snap.baseline.version,
      sourceReleaseId: snap.baseline.sourceRelease.id,
      clientAccountId: accountId,
      clientDisplayName: portal.reporterName ?? 'Client',
      desiredOutcome: portal.summary,
      desiredDate: snap.baseline.targetDate,
      clientLocks: [],
      state: 'Submitted',
      createdAt: at,
      currentRevisionId: null,
    };
    const rec: LiveRecord = {
      v: 1,
      seq: 0,
      portalIssueKey: requestKey,
      providerProjectKey: config.providerProjectKey,
      requestedIssueKey,
      view: { baseline: snap.baseline, capacityPlan: snap.capacityPlan, request, revisions: [], consents: [], execution: null },
      staffed: [],
      executions: [],
      audit: [],
    };
    audit(rec, { op: 'client.submitRequest', role: 'client', accountId, ok: true, code: null, detail: `Requested work ${requestedIssueKey}` });
    await store.saveRecord(rec);
    await store.addToIndex(config.providerProjectKey, { requestId: requestKey, createdAt: at });
    return ok(rec);
  }

  // ---------- offer building (same pricing as the sample adapter) ----------

  function buildOption(view: ProviderRequestView, plan: Plan, label: string, flags: { capacityOnly: boolean; scoped: boolean }, customerPrice: OfferOption['customerPrice']): OfferOption {
    const { baseline, capacityPlan } = view;
    const requested = capacityPlan!.requested.issueKey;
    const reqSnap = baseline.issues.find((i) => i.issueKey === requested);
    const addRequested: IssueChange = { issueKey: requested, field: 'fixVersions', from: [...(reqSnap?.fixVersionIds ?? [])], to: [baseline.sourceRelease.id] };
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
      deferredDeliverableIds: plan.deferred.map((k) => deliverableForIssue(view, k)?.id).filter((x): x is string => !!x),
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

  // ---------- operations ----------

  type Op = (p: Payload, ctx: CallerContext) => Promise<R>;

  const providerOp = (name: string, run: (rec: LiveRecord, p: Payload, actor: ConsentActor) => Promise<R> | R): Op => async (p, ctx) => {
    const a = await providerActor(ctx);
    if (!a.ok) return a;
    const requestId = str(p.requestId);
    if (!requestId) return fail('VALIDATION', 'requestId is required');
    return mutate(requestId, name, 'provider', a.data.accountId, (rec) => run(rec, p, a.data), (rec) => rec.providerProjectKey === a.data.projectKey);
  };

  const clientOp = (name: string, run: (rec: LiveRecord, p: Payload, actor: ConsentActor) => Promise<R> | R): Op => async (p, ctx) => {
    const c = clientCaller(ctx, p.requestId);
    if (!c.ok) return c;
    const actor: ConsentActor = { accountId: c.data.accountId, role: 'client' };
    return mutate(c.data.requestKey, name, 'client', c.data.accountId, (rec) => run(rec, p, actor), (rec) => rec.view.request.clientAccountId === c.data.accountId);
  };

  const ops: Record<string, Op> = {
    'provider.listRequests': async (_p, ctx) => {
      const a = await providerActor(ctx);
      if (!a.ok) return a;
      const config = await store.getConfig();
      if (!config) {
        await store.setConfig({ v: 1, providerProjectKey: a.data.projectKey, providerProjectName: a.data.projectKey, configuredBy: a.data.accountId, configuredAt: nowIso() });
      } else if (config.providerProjectKey !== a.data.projectKey) {
        return denied(`Sela is set up on project ${config.providerProjectKey} on this site.`);
      }
      const list = await store.listRequests(a.data.projectKey);
      const out = [];
      for (const e of list) {
        const rec = await store.getRecord(e.requestId);
        if (rec) out.push({ requestId: e.requestId, createdAt: e.createdAt, state: rec.view.request.state, summary: rec.view.request.desiredOutcome, client: rec.view.request.clientDisplayName });
      }
      out.sort((x, y) => y.createdAt.localeCompare(x.createdAt));
      const open = out.find((r) => !['Resolved', 'Withdrawn'].includes(r.state));
      return ok({ requests: out, latest: (open ?? out[0])?.requestId ?? null, providerProjectKey: a.data.projectKey });
    },

    'provider.getWorkspace': providerOp('provider.getWorkspace', (rec) => ok(withAudit(rec))),

    // Change feed for cross-device sync: no Jira refresh, just the stored sequence.
    'provider.getSeq': async (p, ctx) => {
      const a = await providerActor(ctx);
      if (!a.ok) return a;
      const rec = await store.getRecord(String(p.requestId ?? ''));
      if (!rec || rec.providerProjectKey !== a.data.projectKey) return denied();
      return ok({ seq: rec.seq });
    },
    'client.getSeq': async (p, ctx) => {
      const c = clientCaller(ctx, p.requestId);
      if (!c.ok) return c;
      const rec = await store.getRecord(c.data.requestKey);
      if (!rec || rec.view.request.clientAccountId !== c.data.accountId) return denied();
      return ok({ seq: rec.seq });
    },

    'provider.beginReview': providerOp('provider.beginReview', (rec) => {
      if (!setRequestState(rec.view, 'begin_review', 'provider')) return fail('INVALID_TRANSITION', `Request is ${rec.view.request.state}`);
      return ok(structuredClone(rec.view.request));
    }),

    'provider.saveDraft': providerOp('provider.saveDraft', (rec, p) => {
      const view = rec.view;
      if (!view.capacityPlan) return fail('VALIDATION', 'There is no capacity plan to price this draft.');
      if (view.request.state === 'Submitted') setRequestState(view, 'begin_review', 'provider');
      const decisionDay = str(p.decisionDay);
      const providerLocks = Array.isArray(p.providerLocks) ? p.providerLocks.filter((x): x is string => typeof x === 'string') : [];
      const validUntil = p.validUntil === null ? null : str(p.validUntil);
      const options = Array.isArray(p.options) ? (p.options as { label?: unknown; deferredIssueKeys?: unknown; customerPrice?: unknown }[]) : [];
      if (!decisionDay || !/^\d{4}-\d{2}-\d{2}$/.test(decisionDay)) return fail('VALIDATION', 'decisionDay must be YYYY-MM-DD.');
      if (!options.length || options.length > 3) return fail('VALIDATION', 'A draft needs one to three options.');
      if (validUntil !== null && !Number.isFinite(Date.parse(validUntil))) return fail('VALIDATION', 'Offer expiry is not a valid time.');
      let day;
      try {
        day = solve(solverInputFor(view, providerLocks), decisionDay);
      } catch (e) {
        return fail('VALIDATION', (e as Error).message);
      }
      const plans: Plan[] = [];
      for (const o of options) {
        const keysIn = Array.isArray(o.deferredIssueKeys) ? o.deferredIssueKeys.filter((x): x is string => typeof x === 'string') : [];
        const plan = day.alternatives.find((pl) => pl.deferred.join(',') === [...keysIn].sort().join(','));
        if (!plan) return fail('VALIDATION', `"${String(o.label)}" is not a valid option on ${decisionDay} any more. Search again.`);
        plans.push(plan);
      }
      const at = nowIso();
      const existing = view.revisions.find((r) => r.state === 'Draft');
      const version = existing?.version ?? Math.max(0, ...view.revisions.map((r) => r.version)) + 1;
      const revisionId = existing?.revisionId ?? `REV-${view.request.id}-${version}`;
      const revision: OfferRevision = {
        revisionId,
        requestId: view.request.id,
        version,
        state: 'Draft',
        baselineId: view.baseline.id,
        baselineVersion: view.baseline.version,
        capacityPlanId: view.capacityPlan.id,
        decisionDay,
        modelInputs: { ...structuredClone(view.capacityPlan), providerLocks: [...providerLocks] },
        currency: view.capacityPlan.currency,
        options: plans.map((plan, i) => {
          const price = options[i].customerPrice as { currency?: unknown; minor?: unknown } | null;
          const customerPrice =
            price && typeof price.minor === 'number' && Number.isInteger(price.minor) && price.minor >= 0
              ? { currency: view.capacityPlan!.currency, minor: price.minor }
              : null;
          return {
            ...buildOption(view, plan, String(options[i].label ?? `Option ${i + 1}`).slice(0, 140), day, customerPrice),
            optionId: `OPT-${revisionId.replace(/^REV-/, '')}-${String.fromCharCode(65 + i)}`,
          };
        }),
        validUntil,
        createdAt: at,
        publishedAt: null,
        supersededBy: null,
        internalNotes: [],
      };
      if (existing) view.revisions[view.revisions.indexOf(existing)] = revision;
      else view.revisions.push(revision);
      return ok(structuredClone(revision));
    }),

    'provider.publishRevision': providerOp('provider.publishRevision', (rec, p) => {
      const view = rec.view;
      const revision = view.revisions.find((r) => r.revisionId === p.revisionId);
      if (!revision || revision.state !== 'Draft') return fail('STALE_REVISION', 'Only a draft can be published.');
      if (revision.options.some((o) => o.customerPrice === null)) return fail('VALIDATION', 'Set a customer price for every option before publishing.');
      if (revision.validUntil && Date.parse(revision.validUntil) <= nowMs()) return fail('VALIDATION', 'The offer would already be expired.');
      const changes = findMaterialChanges(view, revision.revisionId, revision.options[0].optionId, null).filter((c) => !c.path.startsWith('capacityPlan.providerLocks'));
      if (changes.length) return fail('STALE_REVISION', 'Jira changed since this draft was priced. Search again.');
      const previous = currentRevision(view);
      if (previous && previous.revisionId !== revision.revisionId) {
        if (previous.state === 'Published') previous.state = 'Withdrawn';
        previous.supersededBy = revision.revisionId;
      }
      if (view.request.state === 'Submitted') setRequestState(view, 'begin_review', 'provider');
      if (view.request.state === 'Estimating') setRequestState(view, 'publish', 'provider');
      const t = nextState(REVISION_TRANSITIONS, revision.state, 'publish', 'provider');
      if (!t.ok) return fail('INVALID_TRANSITION', 'SM02 rejected publish.');
      revision.state = t.to;
      revision.publishedAt = nowIso();
      view.capacityPlan!.providerLocks = [...revision.modelInputs.providerLocks];
      view.request.currentRevisionId = revision.revisionId;
      return ok(structuredClone(revision));
    }),

    'provider.confirmStaffing': providerOp('provider.confirmStaffing', (rec, p) => {
      const rev = rec.view.revisions.find((r) => r.revisionId === p.revisionId);
      if (!rev || !rev.options.some((o) => o.optionId === p.optionId)) return fail('VALIDATION', 'Unknown option.');
      const k = `${p.revisionId}/${p.optionId}`;
      if (!rec.staffed.includes(k)) rec.staffed.push(k);
      return ok({ staffingConfirmed: true as const });
    }),

    'provider.confirmOption': providerOp('provider.confirmOption', (rec, p, actor) =>
      fromConsent(
        confirmOption(rec.view, {
          requestId: rec.view.request.id,
          revisionId: String(p.revisionId ?? ''),
          optionId: String(p.optionId ?? ''),
          expectedRevisionState: p.expectedRevisionState as never,
          ...(typeof p.version === 'number' ? { version: p.version } : {}),
          actor,
          at: nowIso(),
        }),
        (c) => c,
      ),
    ),

    'provider.applyChangeSet': providerOp('provider.applyChangeSet', async (rec, p) => {
      const view = rec.view;
      const operationId = str(p.operationId);
      const revisionId = String(p.revisionId ?? '');
      const optionId = String(p.optionId ?? '');
      if (!operationId) return fail('VALIDATION', 'operationId is required');
      const prior = rec.executions.find(([id]) => id === operationId)?.[1];
      if (prior) {
        return prior.optionId === optionId && prior.revisionId === revisionId
          ? ok(structuredClone(prior))
          : fail('DUPLICATE_OPERATION', 'This operation id was already used for another option.');
      }
      if (view.execution && view.execution.state === 'Verified') return fail('INVALID_TRANSITION', 'This change was already applied and verified.');
      const auth = assertConsentForExecution(view, { requestId: view.request.id, revisionId, optionId, at: nowIso() });
      if (!auth.ok) return fromConsent(auth, () => null as never);
      if (view.baseline.mode !== 'live') return fail('SAMPLE_WRITE_BLOCKED', 'Sample data cannot reach the live Jira writer.');
      const revision = view.revisions.find((r) => r.revisionId === revisionId)!;
      const option = revision.options.find((o) => o.optionId === optionId)!;
      const startedAt = nowIso();
      const results: Execution['attempts'][number]['results'] = [];
      for (const change of auth.data.issueChanges) {
        try {
          const current = parseIssue(expectOk(await deps.user.getIssue(change.issueKey, ['fixVersions']), `issue ${change.issueKey}`));
          if (sorted(current.fixVersionIds) === sorted(change.to)) {
            results.push({ issueKey: change.issueKey, outcome: 'skipped_verified', message: 'Already in the agreed release.' });
            continue;
          }
          if (sorted(current.fixVersionIds) !== sorted(change.from)) {
            results.push({ issueKey: change.issueKey, outcome: 'failed', message: 'Changed in Jira since the agreement; not edited.' });
            continue;
          }
          const res = await deps.user.setFixVersions(change.issueKey, change.to);
          results.push(
            res.status >= 200 && res.status < 300
              ? { issueKey: change.issueKey, outcome: 'saved', message: null }
              : { issueKey: change.issueKey, outcome: 'failed', message: `Jira returned HTTP ${res.status}` },
          );
        } catch (e) {
          results.push({ issueKey: change.issueKey, outcome: 'failed', message: (e as Error).message });
        }
      }
      // Read back every edit from Jira; only a matching read counts as verified (F13).
      const observed: Execution['observed'] = [];
      for (const c of auth.data.issueChanges) {
        const readAt = nowIso();
        try {
          const back = parseIssue(expectOk(await deps.user.getIssue(c.issueKey, ['fixVersions']), `issue ${c.issueKey}`));
          observed.push({ issueKey: c.issueKey, observedFixVersionIds: back.fixVersionIds, matches: sorted(back.fixVersionIds) === sorted(c.to), readAt });
        } catch {
          observed.push({ issueKey: c.issueKey, observedFixVersionIds: null, matches: null, readAt });
        }
      }
      const staffingConfirmed = rec.staffed.includes(`${revisionId}/${optionId}`) || sumHours(option.remainingDeficit) === 0;
      const allMatch = observed.every((o) => o.matches === true);
      const execution: Execution = {
        operationId,
        mode: 'live',
        requestId: view.request.id,
        revisionId,
        optionId,
        state: allMatch ? (staffingConfirmed ? 'Verified' : 'Checking') : observed.some((o) => o.matches) ? 'Partial' : observed.some((o) => o.matches === null) ? 'Unknown' : 'Failed',
        expectedChanges: auth.data.issueChanges,
        observed,
        attempts: [{ attempt: 1, startedAt, results }],
        outstandingDeficit: staffingConfirmed ? Object.fromEntries(Object.keys(option.remainingDeficit).map((s) => [s, 0])) : { ...option.remainingDeficit },
        staffingConfirmed,
      };
      for (const o of observed) {
        const snap = view.baseline.issues.find((i) => i.issueKey === o.issueKey);
        if (snap && o.observedFixVersionIds) snap.fixVersionIds = [...o.observedFixVersionIds].sort();
      }
      view.execution = execution;
      if (execution.state === 'Verified') setRequestState(view, 'verified', 'service');
      rec.executions.push([operationId, execution]);
      return ok(structuredClone(execution));
    }),

    'client.getRequest': async (p, ctx) => {
      const c = clientCaller(ctx, p.requestId);
      if (!c.ok) return c;
      try {
        const existing = await store.getRecord(c.data.requestKey);
        if (!existing) {
          const created = await store.withLock(c.data.requestKey, async () => (await store.getRecord(c.data.requestKey)) ? ok(null) : intake(c.data.requestKey, c.data.accountId));
          if (!created.ok) return created;
        }
      } catch (e) {
        if (e instanceof LockBusyError) return fail('CONFLICT', e.message);
        if (e instanceof JiraError) return fail(e.status === 403 || e.status === 404 ? 'ACCESS_DENIED' : 'VALIDATION', e.message);
        throw e;
      }
      return mutate(c.data.requestKey, 'client.getRequest', 'client', c.data.accountId, (rec) => ok(toClientView(rec.view)), (rec) => rec.view.request.clientAccountId === c.data.accountId);
    },

    'client.submitRequest': async () => fail('VALIDATION', 'Raise a request on the customer portal; Sela picks it up when you open it.'),

    'client.acceptOption': clientOp('client.acceptOption', (rec, p, actor) =>
      fromConsent(
        acceptOption(rec.view, {
          requestId: rec.view.request.id,
          revisionId: String(p.revisionId ?? ''),
          optionId: String(p.optionId ?? ''),
          expectedRevisionState: p.expectedRevisionState as never,
          ...(typeof p.version === 'number' ? { version: p.version } : {}),
          actor,
          at: nowIso(),
        }),
        () => toClientView(rec.view),
      ),
    ),

    'client.counter': clientOp('client.counter', (rec, p, actor) =>
      fromConsent(
        counterOption(rec.view, {
          requestId: rec.view.request.id,
          revisionId: String(p.revisionId ?? ''),
          preferences: counterPreferences(p.preferences, rec.view.capacityPlan?.currency ?? 'USD'),
          ...(typeof p.version === 'number' ? { version: p.version } : {}),
          actor,
          at: nowIso(),
        }),
        () => toClientView(rec.view),
      ),
    ),

    'client.withdraw': clientOp('client.withdraw', (rec, p, actor) =>
      fromConsent(
        withdrawRequest(rec.view, { requestId: rec.view.request.id, revisionId: typeof p.revisionId === 'string' ? p.revisionId : null, actor, at: nowIso() }),
        () => toClientView(rec.view),
      ),
    ),

    'client.requestCancellation': clientOp('client.requestCancellation', (rec, p, actor) =>
      fromConsent(
        requestCancellation(rec.view, {
          requestId: rec.view.request.id,
          revisionId: String(p.revisionId ?? ''),
          optionId: String(p.optionId ?? ''),
          reason: String(p.reason ?? '').slice(0, 1000),
          actor,
          at: nowIso(),
        }),
        (c) => ({ cancellationId: c.id, status: c.status }),
      ),
    ),
  };

  function withAudit(rec: LiveRecord): ProviderRequestView & { audit: AuditEntry[]; seq: number } {
    return { ...structuredClone(rec.view), audit: structuredClone(rec.audit), seq: rec.seq };
  }

  return {
    operations: Object.keys(ops),
    async handle(op: string, payload: unknown, ctx: CallerContext): Promise<R> {
      const run = ops[op];
      if (!run) return fail('VALIDATION', `Unknown operation ${op}`);
      return run(asPayload(payload), ctx);
    },
  };
}
