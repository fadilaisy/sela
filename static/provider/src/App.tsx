// Provider Custom UI: P1 request overview -> P2 what-if -> P3 offer -> P4 confirm.
// All data goes through SelaClient (bridge in Forge, in-memory sample elsewhere).
import type { ReactNode } from 'react';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { ApiResult, ProviderRequestView } from '../../../src/shared/api.ts';
import type { IsoDate } from '../../../src/shared/types.ts';
import type { SelaClient, UiOperationInput, UiOperationName, UiOperationOutput } from '../../ui/data/contract.ts';
import { createSampleClient } from '../../ui/data/sample-client.ts';
import { currentRevision, draftRevision } from '../../ui/data/model.ts';
import { addDays, dateInZone } from '../../ui/format.ts';
import { DUR, motionAllowed } from '../../ui/motion.ts';
import { initWhatIf, whatIfReducer, type WhatIfAction, type WhatIfInputs, type WhatIfState } from './whatif/engine.ts';
import type { Plan } from '../../../src/solver/types.ts';
import type { Screen } from './shell.tsx';
import { Overview, EmptyState, DeniedState, LoadError } from './screens/Overview.tsx';
import { WhatIf } from './screens/WhatIf.tsx';
import { Offer } from './screens/Offer.tsx';
import { Confirm } from './screens/Confirm.tsx';
import { LoadingScreen } from './screens/Loading.tsx';
import { ReleaseImport, type ImportInvoke } from './screens/ReleaseImport.tsx';

/** The alternative the provider chose in P2, carried to P3 for pricing. */
export interface PendingOffer {
  inputs: WhatIfInputs;
  /** Decision day the solver priced; null when dates are hidden. */
  decisionDay: IsoDate | null;
  plan: Plan;
  label: string;
  moneyHidden: boolean;
}

type Load =
  | { status: 'loading' }
  | { status: 'ready'; view: ProviderRequestView }
  | { status: 'denied'; message: string }
  | { status: 'empty' }
  | { status: 'error'; message: string };

export interface ProviderApp {
  client: SelaClient;
  view: ProviderRequestView;
  /** Today's date in the baseline time zone. */
  today: IsoDate;
  sample: boolean;
  screen: Screen;
  navigate: (screen: Screen) => void;
  reload: () => Promise<ProviderRequestView | null>;
  /** Runs an operation; on failure records the message for the screen and returns null. */
  call: <K extends UiOperationName>(op: K, input: UiOperationInput<K>) => Promise<UiOperationOutput<K> | null>;
  actionError: string | null;
  clearError: () => void;
  busy: boolean;
  whatIf: WhatIfState;
  dispatchWhatIf: (action: WhatIfAction) => void;
  restartWhatIf: (view?: ProviderRequestView) => void;
  /** Quote expiry as a calendar date (end of day in the baseline zone). Independent of the forecast day. */
  validUntil: IsoDate | null;
  setValidUntil: (d: IsoDate | null) => void;
  pending: PendingOffer | null;
  setPending: (p: PendingOffer | null) => void;
  /** Opens the release import (SCRUM-91); null outside Forge, where there is no resolver. */
  openImport: (() => void) | null;
}

const Ctx = createContext<ProviderApp | null>(null);

export function useProviderApp(): ProviderApp {
  const app = useContext(Ctx);
  if (!app) throw new Error('useProviderApp outside <App>');
  return app;
}

/** Screen to open after a load, from where the request is in SM01/SM02. */
export function defaultScreen(view: ProviderRequestView): Screen {
  if (view.execution) return 'confirm';
  const rev = currentRevision(view);
  if (rev && ['Accepted', 'Confirmed'].includes(rev.state)) return 'confirm';
  if (rev?.state === 'Stale' && view.consents.some((c) => c.revisionId === rev.revisionId && c.action === 'accept')) return 'confirm';
  return 'overview';
}

function defaultExpiry(view: ProviderRequestView, today: IsoDate): IsoDate {
  const draft = draftRevision(view);
  if (draft?.validUntil) return dateInZone(draft.validUntil, view.baseline.timeZone);
  const next = addDays(today, 1);
  return next > view.baseline.targetDate ? view.baseline.targetDate : next;
}

export type BootstrapFailure = Extract<Load, { status: 'denied' | 'error' }>;

export interface AppProps {
  client: SelaClient;
  /** First screen; defaults from the request state. Tests use it to open P2 directly. */
  initialScreen?: Screen;
  /** Resolver call for the release import. Omitted outside Forge, which hides the import. */
  importInvoke?: ImportInvoke;
  /** A failed live request discovery is not an empty workspace or a fake request. */
  bootstrapFailure?: BootstrapFailure;
}

export function App({ client: initialClient, initialScreen, importInvoke, bootstrapFailure }: AppProps) {
  const [client, setClient] = useState(initialClient);
  const [load, setLoad] = useState<Load>({ status: 'loading' });
  const [screen, setScreen] = useState<Screen | null>(initialScreen ?? null);
  const [whatIf, setWhatIf] = useState<WhatIfState | null>(null);
  const [validUntil, setValidUntil] = useState<IsoDate | null>(null);
  const [pending, setPending] = useState<PendingOffer | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [importing, setImporting] = useState(false);
  const openImport = useMemo(() => (importInvoke ? () => setImporting(true) : null), [importInvoke]);
  const [shownStatus, setShownStatus] = useState<Load['status']>('loading');
  const [leaving, setLeaving] = useState<Load['status'] | null>(null);
  const lastError = useRef('');
  if (load.status === 'error' || load.status === 'denied') lastError.current = load.message;
  if (shownStatus !== load.status) {
    // Derived during render so the old state never unmounts before its fade. Any
    // state but the workspace itself fades out (skeleton, empty, denied, error).
    setShownStatus(load.status);
    setLeaving(shownStatus !== 'ready' && motionAllowed() ? shownStatus : null);
  }
  useEffect(() => {
    if (!leaving) return;
    const t = setTimeout(() => setLeaving(null), DUR + 100);
    return () => clearTimeout(t);
  }, [leaving]);
  const requestId = client.defaultRequestId;
  const loadSeq = useRef(0);

  const reload = useCallback(async (): Promise<ProviderRequestView | null> => {
    if (!requestId) {
      setLoad(bootstrapFailure ?? { status: 'empty' });
      return null;
    }
    const seq = ++loadSeq.current;
    let r: ApiResult<ProviderRequestView>;
    try {
      r = await client.invoke('provider.getWorkspace', { requestId });
    } catch (e) {
      if (seq === loadSeq.current) setLoad({ status: 'error', message: (e as Error).message });
      return null;
    }
    if (seq !== loadSeq.current) return null;
    if (!r.ok) {
      setLoad(r.error.code === 'ACCESS_DENIED' ? { status: 'denied', message: r.error.message } : { status: 'error', message: r.error.message });
      return null;
    }
    const view = r.data;
    const today = dateInZone(client.now(), view.baseline.timeZone);
    setLoad({ status: 'ready', view });
    setScreen((s) => s ?? defaultScreen(view));
    setWhatIf((w) => w ?? initWhatIf(view, today));
    setValidUntil((v) => v ?? defaultExpiry(view, today));
    return view;
  }, [client, requestId, bootstrapFailure]);

  useEffect(() => {
    setLoad({ status: 'loading' });
    void reload();
  }, [reload]);

  // Shared sample (SCRUM-92): read again when the client portal in another tab changes it.
  useEffect(
    () =>
      client.sample?.subscribe?.((kind) => {
        if (kind === 'change') void reload();
      }),
    [client, reload],
  );

  // Live: read again when the client changed the request from another account or device.
  useEffect(() => client.subscribe?.(() => void reload()), [client, reload]);

  const view = load.status === 'ready' ? load.view : null;
  const today = view ? dateInZone(client.now(), view.baseline.timeZone) : null;

  const call = useCallback(
    async <K extends UiOperationName>(op: K, input: UiOperationInput<K>): Promise<UiOperationOutput<K> | null> => {
      setBusy(true);
      setActionError(null);
      try {
        const r = await client.invoke(op, input);
        if (!r.ok) {
          setActionError(r.error.message);
          return null;
        }
        return r.data;
      } catch (e) {
        setActionError(`Couldn't reach Sela: ${(e as Error).message}`);
        return null;
      } finally {
        setBusy(false);
      }
    },
    [client],
  );

  const app = useMemo<ProviderApp | null>(() => {
    if (!view || !today || !whatIf || !screen) return null;
    return {
      client,
      view,
      today,
      sample: client.mode === 'sample',
      screen,
      navigate: (s) => {
        setActionError(null);
        setScreen(s);
      },
      reload,
      call,
      actionError,
      clearError: () => setActionError(null),
      busy,
      whatIf,
      dispatchWhatIf: (a) => setWhatIf((w) => (w ? whatIfReducer(w, a) : w)),
      restartWhatIf: (v = view) => setWhatIf(initWhatIf(v, today)),
      validUntil,
      setValidUntil,
      pending,
      setPending,
      openImport,
    };
  }, [client, view, today, whatIf, screen, reload, call, actionError, busy, validUntil, pending, openImport]);

  const sample = client.mode === 'sample';
  if (importing && importInvoke) {
    return (
      <ReleaseImport
        invoke={importInvoke}
        onBack={() => setImporting(false)}
        backLabel={load.status === 'ready' ? 'Back to change requests' : 'Back'}
      />
    );
  }
  const stateScreen = (status: Load['status'], message: string): ReactNode => {
    if (status === 'loading') return <LoadingScreen sample={sample} />;
    if (status === 'empty') {
      return <EmptyState sample={sample} onTrySample={() => setClient(createSampleClient())} onImport={openImport} />;
    }
    const retry = () => {
      if (bootstrapFailure) window.location.reload();
      else void reload();
    };
    if (status === 'denied') return <DeniedState sample={sample} message={message} onImport={openImport} onRetry={retry} />;
    return <LoadError sample={sample} message={message} onRetry={retry} />;
  };
  let body: ReactNode;
  if (load.status === 'ready' && app) {
    body = (
      <Ctx.Provider value={app}>
        {app.screen === 'overview' && <Overview />}
        {app.screen === 'whatif' && <WhatIf />}
        {app.screen === 'offer' && <Offer />}
        {app.screen === 'confirm' && <Confirm />}
      </Ctx.Provider>
    );
  } else {
    body = stateScreen(load.status, load.status === 'error' || load.status === 'denied' ? load.message : 'Loading');
  }
  // One state to the next (skeleton to content, empty to sample data, error to a
  // retry): the old state stays on top for one fade while the new one fades in
  // underneath, then leaves. Instant without motion.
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
