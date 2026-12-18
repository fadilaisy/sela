// In-process atomic boundary for consent decisions. A real resolver must use
// the same compare-and-swap rule in durable storage: two tabs that read one
// version cannot both commit an acceptance (A3, N4).
import type { ProviderRequestView } from '../shared/api.ts';
import {
  acceptOption,
  assertConsentForExecution,
  confirmOption,
  counterOption,
  invalidateForMaterialChange,
  requestCancellation,
  withdrawRequest,
  type AuthorizedChangeSet,
  type CancellationInput,
  type CancellationRequest,
  type ConsentResult,
  type CounterInput,
  type DecisionInput,
  type ExecutionConsentInput,
  type MaterialChangeInput,
  type MaterialInvalidation,
  type WithdrawInput,
  type WithdrawalOutcome,
} from './index.ts';
import type { Consent } from '../shared/types.ts';

export class ConsentLedger {
  #view: ProviderRequestView;
  #version = 0;

  constructor(initial: ProviderRequestView) {
    this.#view = structuredClone(initial);
  }

  get version(): number {
    return this.#version;
  }

  /** A tab reads this copy and submits decisions with the version it saw. */
  read(): ProviderRequestView {
    return structuredClone(this.#view);
  }

  #commit<T>(expectedVersion: number | undefined, operation: (draft: ProviderRequestView) => ConsentResult<T>): ConsentResult<T> {
    if (expectedVersion !== undefined && expectedVersion !== this.#version) {
      return {
        ok: false,
        error: {
          code: 'CONFLICT',
          message: 'The request changed after this view was read. Refresh and retry.',
        },
      };
    }
    const draft = this.read();
    const result = operation(draft);
    // Rejected decisions may still have appended audit entries or moved an
    // expired/materially changed revision out of a usable state.
    this.#view = draft;
    this.#version += 1;
    return result;
  }

  accept(input: DecisionInput, expectedVersion?: number): ConsentResult<Consent> {
    return this.#commit(expectedVersion, (draft) => acceptOption(draft, input));
  }

  confirm(input: DecisionInput, expectedVersion?: number): ConsentResult<Consent> {
    return this.#commit(expectedVersion, (draft) => confirmOption(draft, input));
  }

  counter(input: CounterInput, expectedVersion?: number): ConsentResult<Consent> {
    return this.#commit(expectedVersion, (draft) => counterOption(draft, input));
  }

  withdraw(input: WithdrawInput, expectedVersion?: number): ConsentResult<WithdrawalOutcome> {
    return this.#commit(expectedVersion, (draft) => withdrawRequest(draft, input));
  }

  requestCancellation(input: CancellationInput, expectedVersion?: number): ConsentResult<CancellationRequest> {
    return this.#commit(expectedVersion, (draft) => requestCancellation(draft, input));
  }

  invalidateForMaterialChange(
    input: MaterialChangeInput,
    expectedVersion?: number,
  ): ConsentResult<MaterialInvalidation> {
    return this.#commit(expectedVersion, (draft) => invalidateForMaterialChange(draft, input));
  }

  authorize(input: ExecutionConsentInput, expectedVersion?: number): ConsentResult<AuthorizedChangeSet> {
    return this.#commit(expectedVersion, (draft) => assertConsentForExecution(draft, input));
  }
}