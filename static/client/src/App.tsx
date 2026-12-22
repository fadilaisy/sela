// Client Custom UI (JSM portal): C1 request -> C2 compare -> C3 accept -> C4 result,
// plus waiting, stale, expired, counter, withdraw, denied and loading states.
// It only ever receives ClientRequestView (F8, F10) through the client.* operations.
import type { ReactNode } from 'react';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { ApiResult, ClientOffer, ClientRequestView } from '../../../src/shared/api.ts';
import type { ClientPortal } from '../../ui/data/contract.ts';
import { DUR, motionAllowed } from '../../ui/motion.ts';
import { decisionBlock, hasAccepted, type Block } from './actions.ts';
import type { Screen } from './shell.tsx';
import { RequestScreen } from './screens/Request.tsx';
import { CompareScreen } from './screens/Compare.tsx';
import { CounterScreen } from './screens/Counter.tsx';
import { AcceptScreen } from './screens/Accept.tsx';
import { ResultScreen } from './screens/Result.tsx';
import { WithdrawScreen } from './screens/Withdraw.tsx';
import { DeniedScreen, EmptyScreen, LoadErrorScreen, LoadingScreen } from './screens/States.tsx';

type Load =
  | { status: 'loading' }
  | { status: 'ready'; view: ClientRequestView }
  | { status: 'denied' }
  | { status: 'empty' }
  | { status: 'error'; message: string };

/** What happened in this session that the client view alone cannot tell (see the SCRUM-85 report). */
export type Note = 'countered' | 'withdrawn' | 'cancellation-requested' | null;

export interface ClientApp {
  portal: ClientPortal;
  view: ClientRequestView;
  sample: boolean;
  screen: Screen;
  navigate: (s: Screen) => void;
  reload: () => Promise<ClientRequestView | null>;
  /** Why accept and counter are unavailable now, or null. Recomputed from the clock on every render. */
  block: Block | null;
  /** The out-of-date offer the server refused, kept so the client can still read it (C1Stale). */
  staleOffer: ClientOffer | null;
  markStale: (offer: ClientOffer) => void;
  staleRevisionId: string | null;
  selectedOptionId: string | null;
  selectOption: (id: string) => void;
  /** Deliverable ids the client wants kept: request locks plus the ones protected on C2. */
  protectedIds: Set<string>;
  toggleProtected: (id: string) => void;
  /**
   * True in the shared sample (SCRUM-92): Protect saves the feature as a client lock on
   * the request, so the provider sees it at once, and it can be switched off again here.
   */
  protectSaved: boolean;
  acceptedOptionId: string | null;
  setAcceptedOptionId: (id: string | null) => void;
  note: Note;
  setNote: (n: Note) => void;
  error: string | null;
  setError: (m: string | null) => void;
  busy: boolean;
  setBusy: (b: boolean) => void;
}

const Ctx = createContext<ClientApp | null>(null);

export function useClientApp(): ClientApp {
  const app = useContext(Ctx);
  if (!app) throw new Error('useClientApp outside <App>');
  return app;
}

export function defaultScreen(view: ClientRequestView): Screen {
  return hasAccepted(view) ? 'result' : 'request';
}

export interface AppProps {
  portal: ClientPortal;
  initialScreen?: Screen;
}

export function App({ portal, initialScreen }: AppProps) {
  const [load, setLoad] = useState<Load>({ status: 'loading' });
  const [screen, setScreen] = useState<Screen | null>(initialScreen ?? null);
  const [staleOffer, setStaleOffer] = useState<ClientOffer | null>(null);
  const [selectedOptionId, setSelected] = useState<string | null>(null);
  const [protectedIds, setProtected] = useState<Set<string>>(new Set());
  const [acceptedOptionId, setAcceptedOptionId] = useState<string | null>(null);
  const [note, setNote] = useState<Note>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [shownStatus, setShownStatus] = useState<Load['status']>('loading');
  const [leaving, setLeaving] = useState<Load['status'] | null>(null);
  const lastError = useRef('');
  if (load.status === 'error') lastError.current = load.message;
  if (shownStatus !== load.status) {
    // Derived during render so the old state never unmounts before its fade.
    setShownStatus(load.status);
    setLeaving(shownStatus !== 'ready' && motionAllowed() ? shownStatus : null);
  }
  useEffect(() => {
    if (!leaving) return;
    const t = setTimeout(() => setLeaving(null), DUR + 100);
    return () => clearTimeout(t);
  }, [leaving]);
  const requestId = portal.defaultRequestId;
  const seq = useRef(0);

  const reload = useCallback(async (): Promise<ClientRequestView | null> => {
    if (!requestId) {
      setLoad({ status: 'empty' });
      return null;
    }
    const mine = ++seq.current;
    let r: ApiResult<ClientRequestView>;
    try {
      r = await portal.invoke('client.getRequest', { requestId });
    } catch (e) {
      if (mine === seq.current) setLoad({ status: 'error', message: (e as Error).message });
      return null;
    }
    if (mine !== seq.current) return null;
    if (!r.ok) {
      setLoad(r.error.code === 'ACCESS_DENIED' ? { status: 'denied' } : { status: 'error', message: r.error.message });
      return null;
    }
    const view = r.data;
    setLoad({ status: 'ready', view });
    setScreen((s) => s ?? defaultScreen(view));
    setSelected((id) => (view.offer?.options.some((o) => o.optionId === id) ? id : view.offer?.options[0]?.optionId ?? null));
    setProtected((p) => new Set([...p, ...view.clientLocks.map((l) => l.deliverableId)]));
    return view;
  }, [portal, requestId]);

  useEffect(() => {
    setLoad({ status: 'loading' });
    void reload();
  }, [reload]);

  // Shared sample (SCRUM-92): read again when the provider in another tab changes it.
  useEffect(
    () =>
      portal.sample?.subscribe?.((kind) => {
        if (kind === 'change') void reload();
      }),
    [portal, reload],
  );

  // Live: read again when the provider changed the request from another account or device.
  useEffect(() => portal.subscribe?.(() => void reload()), [portal, reload]);

  const view = load.status === 'ready' ? load.view : null;
  // A newer offer replaces the one the server called out of date.
  const liveStale = staleOffer && (!view?.offer || view.offer.revisionId === staleOffer.revisionId) ? staleOffer : null;
  const staleRevisionId = liveStale?.revisionId ?? null;

  const app = useMemo<ClientApp | null>(() => {
    if (!view || !screen) return null;
    return {
      portal,
      view,
      sample: portal.mode === 'sample',
      screen,
      navigate: (s) => {
        setError(null);
        setScreen(s);
      },
      reload,
      block: decisionBlock(view.offer ?? liveStale, portal.now(), staleRevisionId),
      staleOffer: liveStale,
      markStale: setStaleOffer,
      staleRevisionId,
      selectedOptionId,
      selectOption: setSelected,
      protectedIds,
      toggleProtected: (id) => {
        const on = !protectedIds.has(id);
        setProtected((p) => {
          const next = new Set(p);
          if (on) next.add(id);
          else next.delete(id);
          return next;
        });
        const save = portal.sample?.setClientLock;
        if (save) void save(id, on).then(() => reload());
      },
      protectSaved: !!portal.sample?.setClientLock,
      acceptedOptionId,
      setAcceptedOptionId,
      note,
      setNote,
      error,
      setError,
      busy,
      setBusy,
    };
  }, [portal, view, screen, reload, liveStale, staleRevisionId, selectedOptionId, protectedIds, acceptedOptionId, note, error, busy]);

  const sample = portal.mode === 'sample';
  const stateScreen = (status: Load['status'], message: string): ReactNode => {
    if (status === 'loading') return <LoadingScreen sample={sample} />;
    if (status === 'denied') return <DeniedScreen sample={sample} />;
    if (status === 'empty') return <EmptyScreen sample={sample} />;
    return <LoadErrorScreen sample={sample} message={message} onRetry={() => void reload()} />;
  };
  const body =
    load.status === 'ready' && app ? (
      <Ctx.Provider value={app}>
        {app.screen === 'request' && <RequestScreen />}
        {app.screen === 'compare' && <CompareScreen />}
        {app.screen === 'counter' && <CounterScreen />}
        {app.screen === 'accept' && <AcceptScreen />}
        {app.screen === 'result' && <ResultScreen />}
        {app.screen === 'withdraw' && <WithdrawScreen />}
      </Ctx.Provider>
    ) : (
      stateScreen(load.status, load.status === 'error' ? load.message : 'Loading')
    );
  // Skeleton to content (and error to a retry): the old state stays on top for one
  // fade while the new one fades in underneath, in the same place. Instant without motion.
  return (
    <div className="sela-reveal">
      <div key={load.status} className="sela-reveal__content">{body}</div>
      {leaving && (
        <div
          key={`leaving-${leaving}`}
          className="sela-reveal__skeleton"
          aria-hidden="true"
          ref={(el) => el?.setAttribute('inert', '')}
          onAnimationEnd={(e) => e.target === e.currentTarget && setLeaving(null)}
        >
          {stateScreen(leaving, lastError.current)}
        </div>
      )}
    </div>
  );
}
