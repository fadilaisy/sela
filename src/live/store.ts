// Persistent live records in Forge-hosted storage (KVS). Plain TypeScript: the
// Forge KVS client is injected as a KvPort, so tests run on an in-memory map.
//
// Forge storage is already scoped to one installation (one site, one
// environment), so a record on one site is never visible to another. Keys
// still carry the project key so two provider projects on one site stay apart.
import type { ProviderRequestView } from '../shared/api.ts';
import type { Execution, IsoDateTime } from '../shared/types.ts';

/** Minimal KVS surface Sela needs. `setIfAbsent` returns false when the key exists. */
export interface KvPort {
  get<T>(key: string): Promise<T | undefined>;
  set<T>(key: string, value: T): Promise<void>;
  setIfAbsent<T>(key: string, value: T, ttlSeconds: number): Promise<boolean>;
  delete(key: string): Promise<void>;
}

export interface AuditEntry {
  at: IsoDateTime;
  op: string;
  role: 'provider' | 'client' | 'service';
  accountId: string;
  ok: boolean;
  code: string | null;
  detail: string | null;
}

/** One live change request, keyed by the JSM request issue key. */
export interface LiveRecord {
  v: 1;
  /** Bumped on every successful write; lets readers detect a concurrent change. */
  seq: number;
  /** JSM request (portal) issue key. Also the Sela request id. */
  portalIssueKey: string;
  /** Jira Software project the provider works in. */
  providerProjectKey: string;
  /** Jira issue that holds the requested work in the provider project. */
  requestedIssueKey: string;
  view: ProviderRequestView;
  /** `${revisionId}/${optionId}` the provider confirmed as staffed. */
  staffed: string[];
  /** Idempotency: operationId -> execution, so a retried apply never writes twice. */
  executions: [string, Execution][];
  audit: AuditEntry[];
}

/** Site-wide Sela settings: which Jira project the provider runs Sela from. */
export interface LiveConfig {
  v: 1;
  providerProjectKey: string;
  providerProjectName: string;
  /** Account that opened Sela first as a provider; informational. */
  configuredBy: string;
  configuredAt: IsoDateTime;
}

export interface RequestIndexEntry {
  requestId: string;
  createdAt: IsoDateTime;
}

const AUDIT_LIMIT = 300;
const safe = (s: string) => s.replace(/[^A-Za-z0-9_-]/g, '_');

export const keys = {
  config: () => 'sela:config',
  record: (requestId: string) => `sela:req:${safe(requestId)}`,
  index: (projectKey: string) => `sela:index:${safe(projectKey)}`,
  lock: (requestId: string) => `sela:lock:${safe(requestId)}`,
};

export class LockBusyError extends Error {
  constructor() {
    super('Another change to this request is in progress. Try again in a moment.');
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function createStore(kv: KvPort) {
  async function withLock<T>(requestId: string, run: () => Promise<T>): Promise<T> {
    const key = keys.lock(requestId);
    const token = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    let got = false;
    for (let attempt = 0; attempt < 8 && !got; attempt++) {
      got = await kv.setIfAbsent(key, token, 60);
      if (!got) await sleep(150 * (attempt + 1));
    }
    if (!got) throw new LockBusyError();
    try {
      return await run();
    } finally {
      // Only release a lock we still hold; an expired lock may belong to someone else now.
      const held = await kv.get<string>(key);
      if (held === token) await kv.delete(key);
    }
  }

  return {
    withLock,
    getConfig: () => kv.get<LiveConfig>(keys.config()),
    setConfig: (c: LiveConfig) => kv.set(keys.config(), c),
    getRecord: (requestId: string) => kv.get<LiveRecord>(keys.record(requestId)),
    async saveRecord(r: LiveRecord): Promise<void> {
      r.seq += 1;
      r.audit = r.audit.slice(-AUDIT_LIMIT);
      await kv.set(keys.record(r.portalIssueKey), r);
    },
    async listRequests(projectKey: string): Promise<RequestIndexEntry[]> {
      return (await kv.get<RequestIndexEntry[]>(keys.index(projectKey))) ?? [];
    },
    async addToIndex(projectKey: string, entry: RequestIndexEntry): Promise<void> {
      const list = (await kv.get<RequestIndexEntry[]>(keys.index(projectKey))) ?? [];
      if (list.some((e) => e.requestId === entry.requestId)) return;
      await kv.set(keys.index(projectKey), [...list, entry]);
    },
  };
}

export type Store = ReturnType<typeof createStore>;

/** In-memory KvPort for tests and local runs. TTLs are honoured. */
export function memoryKv(): KvPort & { dump(): Map<string, unknown> } {
  const data = new Map<string, { value: unknown; until: number | null }>();
  const live = (k: string) => {
    const e = data.get(k);
    if (e && e.until !== null && e.until < Date.now()) data.delete(k);
    return data.get(k);
  };
  return {
    async get<T>(k: string) {
      const e = live(k);
      return e ? (structuredClone(e.value) as T) : undefined;
    },
    async set<T>(k: string, v: T) {
      data.set(k, { value: structuredClone(v), until: null });
    },
    async setIfAbsent<T>(k: string, v: T, ttl: number) {
      if (live(k)) return false;
      data.set(k, { value: structuredClone(v), until: Date.now() + ttl * 1000 });
      return true;
    },
    async delete(k: string) {
      data.delete(k);
    },
    dump: () => new Map([...data].map(([k, e]) => [k, e.value])),
  };
}
