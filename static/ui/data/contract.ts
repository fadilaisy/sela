// Operations the Custom UIs call. ApiContract (src/shared/api.ts) is the source of
// truth; ProposedContract lists the operations the provider UI needs that the shared
// contract does not have yet. They use the same naming and ApiResult envelope so they
// can move into src/shared/api.ts unchanged (see the SCRUM-87 report).
import type { ApiContract, ApiResult, ClientRequestView } from '../../../src/shared/api.ts';
import type { DataMode, IsoDate, IsoDateTime, Money, OfferRevision } from '../../../src/shared/types.ts';

export interface DraftOptionInput {
  label: string;
  /** Issue keys moved to the later release. The server re-runs the solver to price them. */
  deferredIssueKeys: string[];
  /** Customer price set by the provider (D4); null keeps the draft unpublishable. */
  customerPrice: Money | null;
}

export interface ProposedContract {
  /**
   * Create or replace the request's draft revision from a what-if run. The server
   * re-solves on its own snapshot, so the client cannot invent hours or costs.
   * Needed because publishRevision only takes ids (no price, no expiry).
   */
  'provider.saveDraft': {
    role: 'provider';
    input: {
      requestId: string;
      decisionDay: IsoDate;
      providerLocks: string[];
      /** Explicit quote expiry, independent of decisionDay (SRS A04). */
      validUntil: IsoDateTime | null;
      options: DraftOptionInput[];
    };
    output: OfferRevision;
  };
  /** Provider states that the bought hours are staffed; applyChangeSet has no field for it. */
  'provider.confirmStaffing': {
    role: 'provider';
    input: { requestId: string; revisionId: string; optionId: string };
    output: { staffingConfirmed: true };
  };
  /**
   * Extends the shared client.acceptOption / client.counter inputs with the revision
   * version the client saw. The consent module already checks it (DecisionInput.version);
   * src/shared/api.ts does not carry it yet. Optional so existing callers still fit.
   */
  'client.acceptOption': { role: 'client'; input: { version?: number }; output: ClientRequestView };
  'client.counter': { role: 'client'; input: { version?: number }; output: ClientRequestView };
  /**
   * D5: after acceptance the client cannot withdraw; it asks for a human-reviewed
   * cancellation instead (consent requestCancellation). Needed because client.withdraw
   * returns CANCELLATION_REQUIRED after acceptance and the shared contract has no
   * operation for the follow-up (see the SCRUM-85 report).
   */
  'client.requestCancellation': {
    role: 'client';
    input: { requestId: string; revisionId: string; optionId: string; reason: string };
    output: { cancellationId: string; status: 'PendingReview' };
  };
}

export type UiContract = ApiContract & ProposedContract;
export type UiOperationName = keyof UiContract;
export type UiOperationInput<K extends UiOperationName> = UiContract[K]['input'];
export type UiOperationOutput<K extends UiOperationName> = UiContract[K]['output'];

/** Operations the client portal may call. The server checks the role again (N1). */
export type ClientOperationName = Extract<UiOperationName, `client.${string}`>;

/**
 * The client portal's view of SelaClient: client.* operations only, so client
 * screens cannot reach provider views even by mistake. Any SelaClient fits.
 */
export interface ClientPortal {
  readonly mode: DataMode;
  readonly defaultRequestId: string | null;
  now(): IsoDateTime;
  invoke<K extends ClientOperationName>(op: K, input: UiOperationInput<K>): Promise<ApiResult<UiOperationOutput<K>>>;
  readonly sample?: SampleControls;
  /** Live only: called when the stored request changed (another account, browser or device). */
  subscribe?(listener: () => void): () => void;
}

/** Typed access to the Sela resolver, or to the in-memory sample. */
export interface SelaClient {
  readonly mode: DataMode;
  /** Request to open first; null when the page has none (empty state). */
  readonly defaultRequestId: string | null;
  /** Current time for this data source. The sample uses a fixed Atlas clock. */
  now(): IsoDateTime;
  invoke<K extends UiOperationName>(op: K, input: UiOperationInput<K>): Promise<ApiResult<UiOperationOutput<K>>>;
  /** Present on the sample client only: stand-ins for the other party and for Jira edits. */
  readonly sample?: SampleControls;
  /** Live only: called when the stored request changed (another account, browser or device). */
  subscribe?(listener: () => void): () => void;
}

export interface SampleControls {
  readonly scenario: SampleScenario;
  /** Simulate an estimate edit in Jira, the way Sela's change watcher would see it. */
  editEstimate(issueKey: string, skill: string, hours: number): void;
  /** Every operation invoked on this client, in order (tests check no Jira write follows a client decision). */
  readonly calls: readonly UiOperationName[];
  /** Number of edits the sample Jira writer has applied. */
  readonly writes: number;
  /** Stand-in for the provider in the client sample: confirm the accepted option, or apply and check it. */
  actAsProvider(step: 'confirm' | 'apply'): Promise<ApiResult<unknown>>;
  /** True when this client shares one sample server with other tabs (SCRUM-92, shared-sample.ts). */
  readonly shared: boolean;
  /** Changes to the shared sample from either app, oldest first (empty for a private sample). */
  readonly operations: readonly { op: string; at: IsoDateTime; ok: boolean }[];
  /** Shared sample only: Protect on the compare page saves the feature as a client lock on the request. */
  setClientLock?(deliverableId: string, on: boolean): Promise<boolean>;
  /** Shared sample only: seed the scenario again for every tab. */
  reset?(): Promise<void>;
  /** Shared sample only: called after another tab changed ('change') or reset ('reset') the sample. */
  subscribe?(listener: (kind: 'change' | 'reset') => void): () => void;
}

/**
 * Sample states. Provider: atlas, empty, denied, money-hidden, dates-hidden.
 * Client portal adds: waiting (no offer yet), two-options (Dec 19 offer with two
 * choices), expired (quote expiry passed), stale (Jira changes while the client
 * decides, so the first accept or counter is refused), accepted, confirmed (pending resolution) and verified.
 */
export type SampleScenario =
  | 'atlas'
  | 'empty'
  | 'denied'
  | 'money-hidden'
  | 'dates-hidden'
  | 'waiting'
  | 'two-options'
  | 'expired'
  | 'stale'
  | 'accepted'
  | 'confirmed'
  | 'verified';
