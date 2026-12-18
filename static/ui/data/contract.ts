// Operations the Custom UIs call. ApiContract (src/shared/api.ts) is the source of
// truth; ProposedContract lists the operations the provider UI needs that the shared
// contract does not have yet. They use the same naming and ApiResult envelope so they
// can move into src/shared/api.ts unchanged (see the SCRUM-87 report).
import type { ApiContract, ApiResult } from '../../../src/shared/api.ts';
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
}

export type UiContract = ApiContract & ProposedContract;
export type UiOperationName = keyof UiContract;
export type UiOperationInput<K extends UiOperationName> = UiContract[K]['input'];
export type UiOperationOutput<K extends UiOperationName> = UiContract[K]['output'];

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
}

export interface SampleControls {
  readonly scenario: SampleScenario;
  /** Simulate an estimate edit in Jira, the way Sela's change watcher would see it. */
  editEstimate(issueKey: string, skill: string, hours: number): void;
}

export type SampleScenario = 'atlas' | 'empty' | 'denied' | 'money-hidden' | 'dates-hidden';
