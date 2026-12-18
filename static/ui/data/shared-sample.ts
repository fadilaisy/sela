// Shared sample state (SCRUM-92). When the provider and client apps run side by side
// on one origin (npm run dev:demo), both sample clients read and write one snapshot
// of the sample server: the provider view with its revisions and consent audit, the
// clock, the counters and the operation log. localStorage holds the snapshot under
// one key per scenario; BroadcastChannel (and the storage event as a fallback) tells
// the other tab to read it again. Sample mode only: the live bridge never sees this.
import type { ProviderRequestView } from '../../../src/shared/api.ts';
import type { Execution, IsoDate } from '../../../src/shared/types.ts';
import type { SampleScenario } from './contract.ts';

export interface SampleOperation {
  /** An operation name, or a sample stand-in such as 'sample.protect'. */
  op: string;
  at: string;
  ok: boolean;
}

/** Everything the sample server holds, as plain JSON. */
export interface SampleSnapshot {
  v: 1;
  /** New id on every seed or reset, so another tab can tell a reset from a change. */
  epoch: string;
  /** Bumped on every write. */
  seq: number;
  seed: { scenario: SampleScenario; today: IsoDate | null };
  clockMs: number;
  view: ProviderRequestView;
  staffed: string[];
  executions: [string, Execution][];
  writes: number;
  staleBeforeDecision: boolean;
  /** Operations that changed the sample, oldest first (both apps). */
  log: SampleOperation[];
}

export type SampleChange = 'change' | 'reset';

export interface SampleStore {
  load(): SampleSnapshot | null;
  /** Saves the snapshot and tells the other connections. */
  save(snapshot: SampleSnapshot): void;
  /** Called when another connection saved. Returns an unsubscribe function. */
  subscribe(listener: () => void): () => void;
}

/**
 * In-memory bus for tests: each connect() is one "tab". A save on one connection
 * notifies the others, never itself, like localStorage and BroadcastChannel do.
 */
export function createMemorySampleBus() {
  let stored: string | null = null;
  const tabs = new Set<Set<() => void>>();
  return {
    connect(): SampleStore {
      const mine = new Set<() => void>();
      tabs.add(mine);
      return {
        load: () => (stored ? (JSON.parse(stored) as SampleSnapshot) : null),
        save(snapshot) {
          stored = JSON.stringify(snapshot);
          for (const t of tabs) if (t !== mine) for (const l of t) l();
        },
        subscribe(listener) {
          mine.add(listener);
          return () => mine.delete(listener);
        },
      };
    },
    get raw() {
      return stored;
    },
  };
}

export const SAMPLE_STORAGE_KEY = 'sela-sample-v1';

/** localStorage + BroadcastChannel store, or null where storage is blocked (e.g. a sandboxed iframe). */
export function createBrowserSampleStore(scenario: SampleScenario, win: Window = window): SampleStore | null {
  const key = scenario === 'atlas' ? SAMPLE_STORAGE_KEY : `${SAMPLE_STORAGE_KEY}:${scenario}`;
  let storage: Storage;
  try {
    storage = win.localStorage;
    const probe = `${key}:probe`;
    storage.setItem(probe, '1');
    storage.removeItem(probe);
  } catch {
    return null;
  }
  const Channel = (win as unknown as { BroadcastChannel?: typeof BroadcastChannel }).BroadcastChannel;
  const channel = Channel ? new Channel(key) : null;
  const listeners = new Set<() => void>();
  let lastRaw: string | null = null;
  const fire = () => {
    const raw = storage.getItem(key);
    // The channel message and the storage event both arrive for one save.
    if (raw === lastRaw) return;
    lastRaw = raw;
    for (const l of listeners) l();
  };
  channel?.addEventListener('message', fire);
  win.addEventListener('storage', (e) => {
    if (e.key === key) fire();
  });
  return {
    load() {
      const raw = storage.getItem(key);
      lastRaw = raw;
      if (!raw) return null;
      try {
        const s = JSON.parse(raw) as SampleSnapshot;
        return s?.v === 1 ? s : null;
      } catch {
        return null;
      }
    },
    save(snapshot) {
      const raw = JSON.stringify(snapshot);
      try {
        storage.setItem(key, raw);
      } catch {
        return;
      }
      lastRaw = raw;
      channel?.postMessage({ seq: snapshot.seq, epoch: snapshot.epoch });
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** A YYYY-MM-DD that is a real calendar day, else null. */
export function parseSampleDay(text: string | null | undefined): IsoDate | null {
  if (!text || !DAY.test(text)) return null;
  const d = new Date(`${text}T00:00:00Z`);
  return Number.isFinite(d.getTime()) && d.toISOString().slice(0, 10) === text ? text : null;
}

export interface PageSampleOptions {
  scenario: SampleScenario;
  today?: IsoDate;
  reset: boolean;
  store?: SampleStore;
}

/**
 * Sample options for a page load: ?today=YYYY-MM-DD (else `defaultToday`, set by
 * dev:demo), ?reset=1, and the shared browser store. ?reset=1 is removed from the
 * address after it is read, so a later reload keeps the state.
 */
export function pageSampleOptions(
  params: URLSearchParams,
  scenario: SampleScenario,
  defaultToday: string | undefined,
  win: Window | undefined = typeof window === 'undefined' ? undefined : window,
): PageSampleOptions {
  const today = parseSampleDay(params.get('today')) ?? parseSampleDay(defaultToday) ?? undefined;
  const reset = params.get('reset') === '1';
  const store = win ? createBrowserSampleStore(scenario, win) ?? undefined : undefined;
  if (reset && win) {
    const url = new URL(win.location.href);
    url.searchParams.delete('reset');
    win.history.replaceState(win.history.state, '', url);
  }
  return { scenario, today, reset, store };
}
