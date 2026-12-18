// Page chrome shared by every provider screen: neutral header (breadcrumb, ink
// title, status), the sample badge and the numbered stage stepper (PILOT).
import type { ReactNode } from 'react';
import { Stepper, type Step } from '../../ui/primitives/index.ts';

export type Screen = 'overview' | 'whatif' | 'offer' | 'confirm';
export type Stage = 'request' | 'whatif' | 'offer' | 'confirm';

export const STAGE_OF: Record<Screen, Stage> = {
  overview: 'request',
  whatif: 'whatif',
  offer: 'offer',
  confirm: 'confirm',
};

const STEPS: { screen: Screen; label: string }[] = [
  { screen: 'overview', label: 'Request' },
  { screen: 'whatif', label: 'What-if' },
  { screen: 'offer', label: 'Offer' },
  { screen: 'confirm', label: 'Confirm' },
];

export interface PageProps {
  screen: Screen;
  breadcrumb: ReactNode;
  title: ReactNode;
  status?: ReactNode;
  sub?: ReactNode;
  actions?: ReactNode;
  sample: boolean;
  /** Hide the stepper on screens outside the flow (denied, empty). */
  showStepper?: boolean;
  onNavigate?: (screen: Screen) => void;
  busy?: boolean;
  children: ReactNode;
}

export function Page({ screen, breadcrumb, title, status, sub, actions, sample, showStepper = true, onNavigate, busy, children }: PageProps) {
  const current = STEPS.findIndex((s) => s.screen === screen);
  const steps: Step[] = STEPS.map((s, i) => ({
    key: s.screen,
    label: s.label,
    state: i < current ? 'done' : i === current ? 'current' : 'todo',
    onSelect: onNavigate && i !== current ? () => onNavigate(s.screen) : undefined,
  }));
  return (
    <div className="sela-page" data-stage={STAGE_OF[screen]}>
      <div className="sela-page__inner">
        <header className="sela-header">
          <div className="sela-header__row">
            <div className="sela-header__text">
              <div className="sela-header__crumb">
                <span>{breadcrumb}</span>
                {sample && (
                  <span className="sela-badge" title="Fictional Atlas data. Nothing here reads or writes Jira.">
                    <span className="sela-dot" aria-hidden="true" />
                    Sample data
                  </span>
                )}
              </div>
              <div className="sela-header__title">
                <h1>{title}</h1>
                {status}
              </div>
              {sub && <div className="sela-header__sub">{sub}</div>}
            </div>
            {actions && <div className="sela-header__actions">{actions}</div>}
          </div>
          {showStepper && <Stepper steps={steps} />}
        </header>
        <main className="sela-main" aria-busy={busy || undefined}>
          {children}
        </main>
      </div>
    </div>
  );
}
