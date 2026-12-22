// Page chrome shared by the provider and client Custom UIs: neutral header
// (breadcrumb, ink title, status), the sample badge and the numbered stage
// stepper (PILOT). Each app passes its own steps and the current stage.
import type { ReactNode } from 'react';
import { createContext, useContext, useEffect, useRef } from 'react';
import { Stepper, type Step } from './Stepper.tsx';

export type StageName = 'request' | 'whatif' | 'offer' | 'confirm' | 'done';

export interface PageFrameProps {
  /** Sets --stage-* for the stepper number, selected choices and the focus ring. */
  stage: StageName;
  breadcrumb: ReactNode;
  title: ReactNode;
  status?: ReactNode;
  sub?: ReactNode;
  actions?: ReactNode;
  sample: boolean;
  /** Omit to hide the stepper (screens outside the flow: denied, empty). */
  steps?: Step[];
  busy?: boolean;
  /**
   * Move focus to the title when the page mounts and nothing else holds focus, so a
   * keyboard or screen-reader user lands on the new screen after a step change.
   */
  focusTitle?: boolean;
  children: ReactNode;
}

export function SampleBadge() {
  return (
    <span className="sela-badge" title="Fictional Atlas data. Nothing here reads or writes Jira.">
      <span className="sela-dot" aria-hidden="true" />
      Sample data
    </span>
  );
}

/**
 * Resets the shared sample (SCRUM-92). Pages show a "Reset sample" control next to the
 * sample badge only when a value is provided, which the apps do for the shared sample.
 */
export const SampleResetContext = createContext<(() => void) | null>(null);

export function SampleReset() {
  const reset = useContext(SampleResetContext);
  if (!reset) return null;
  return (
    <button type="button" className="sela-badge sela-badge--action" onClick={reset} title="Start the sample again in every tab">
      Reset sample
    </button>
  );
}

export function PageFrame({ stage, breadcrumb, title, status, sub, actions, sample, steps, busy, focusTitle, children }: PageFrameProps) {
  const h1 = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (focusTitle && (!document.activeElement || document.activeElement === document.body)) h1.current?.focus();
  }, [focusTitle]);
  return (
    <div className="sela-page" data-stage={stage}>
      <div className="sela-page__inner">
        <header className="sela-header">
          <div className="sela-header__row">
            <div className="sela-header__text">
              <div className="sela-header__crumb">
                <span>{breadcrumb}</span>
                {sample && <SampleBadge />}
                {sample && <SampleReset />}
              </div>
              <div className="sela-header__title">
                <h1 ref={h1} tabIndex={focusTitle ? -1 : undefined}>{title}</h1>
                {status}
              </div>
              {sub && <div className="sela-header__sub">{sub}</div>}
            </div>
            {actions && <div className="sela-header__actions">{actions}</div>}
          </div>
          {steps && <Stepper steps={steps} />}
        </header>
        <main className="sela-main" aria-busy={busy || undefined}>
          {children}
        </main>
      </div>
    </div>
  );
}
