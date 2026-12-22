// SelaClient over the Forge bridge. Resolver function keys are the operation names
// (src/shared/api.ts). The server checks role, site, project and participant (N1).
import type { ApiResult } from '../../../src/shared/api.ts';
import type { SelaClient, UiOperationInput, UiOperationName, UiOperationOutput } from './contract.ts';

export type BridgeInvoke = (functionKey: string, payload: Record<string, unknown>) => Promise<unknown>;

function isApiResult(v: unknown): v is ApiResult<unknown> {
  if (!v || typeof v !== 'object' || !('ok' in v)) return false;
  const r = v as { ok: unknown; data?: unknown; error?: { code?: unknown; message?: unknown } };
  if (r.ok === true) return 'data' in r;
  return r.ok === false && typeof r.error?.code === 'string' && typeof r.error?.message === 'string';
}

export interface BridgeClientOptions {
  requestId: string | null;
  /** Injected for tests; defaults to @forge/bridge invoke, loaded on first use. */
  invoke?: BridgeInvoke;
  /** Change-feed operation for live sync; omitted means no polling. */
  seqOp?: 'provider.getSeq' | 'client.getSeq';
  /** Poll interval in ms (default 8000). */
  pollMs?: number;
}

export function createBridgeClient(opts: BridgeClientOptions): SelaClient {
  let bridge: BridgeInvoke | undefined = opts.invoke;
  const load = async (): Promise<BridgeInvoke> => {
    if (!bridge) {
      const mod = await import('@forge/bridge');
      bridge = (key, payload) => mod.invoke(key, payload);
    }
    return bridge;
  };
  return {
    mode: 'live',
    defaultRequestId: opts.requestId,
    now: () => new Date().toISOString(),
    async invoke<K extends UiOperationName>(op: K, input: UiOperationInput<K>): Promise<ApiResult<UiOperationOutput<K>>> {
      const call = await load();
      const result = await call(op, input as unknown as Record<string, unknown>);
      if (!isApiResult(result)) throw new Error(`Sela resolver returned an unexpected response for ${op}`);
      return result as ApiResult<UiOperationOutput<K>>;
    },
    ...(opts.seqOp && opts.requestId
      ? {
          // Storage is the source of truth; this only asks whether it moved since the last look.
          subscribe(listener: () => void) {
            let last: number | null = null;
            let stopped = false;
            const tick = async () => {
              if (stopped || (typeof document !== 'undefined' && document.hidden)) return;
              try {
                const call = await load();
                const r = (await call(opts.seqOp!, { requestId: opts.requestId })) as ApiResult<{ seq: number }>;
                if (!r.ok) return;
                if (last !== null && r.data.seq !== last) listener();
                last = r.data.seq;
              } catch {
                // Offline or a transient error: try again on the next tick.
              }
            };
            void tick();
            const timer = setInterval(() => void tick(), opts.pollMs ?? 8000);
            return () => {
              stopped = true;
              clearInterval(timer);
            };
          },
        }
      : {}),
  };
}
