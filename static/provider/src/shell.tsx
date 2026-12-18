// Page chrome shared by every provider screen: neutral header (breadcrumb, ink
// title, status), the sample badge and the numbered stage stepper (PILOT).
import type { ReactNode } from 'react';
import { PageFrame, type Step } from '../../ui/primitives/index.ts';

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
    <PageFrame
      stage={STAGE_OF[screen]}
      breadcrumb={breadcrumb}
      title={title}
      status={status}
      sub={sub}
      actions={actions}
      sample={sample}
      steps={showStepper ? steps : undefined}
      busy={busy}
    >
      {children}
    </PageFrame>
  );
}