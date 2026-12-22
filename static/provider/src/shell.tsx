// Page chrome shared by every provider screen: neutral header (breadcrumb, ink
// title, status), the sample badge and the stage stepper with icons (PILOT):
// Request, What-if, Offer, Confirm, Done. Done only once the execution is verified.
import type { ReactNode } from 'react';
import { PageFrame, type StageIconName, type Step } from '../../ui/primitives/index.ts';

export type Screen = 'overview' | 'whatif' | 'offer' | 'confirm';
export type Stage = 'request' | 'whatif' | 'offer' | 'confirm';

export const STAGE_OF: Record<Screen, Stage> = {
  overview: 'request',
  whatif: 'whatif',
  offer: 'offer',
  confirm: 'confirm',
};

/** The stepper's steps: one per screen, plus "Done" once the execution is verified. */
type StepKey = Screen | 'done';

const STEPS: { key: StepKey; label: string; icon: StageIconName }[] = [
  { key: 'overview', label: 'Request', icon: 'request' },
  { key: 'whatif', label: 'What-if', icon: 'compare' },
  { key: 'offer', label: 'Offer', icon: 'offer' },
  { key: 'confirm', label: 'Confirm', icon: 'confirm' },
  { key: 'done', label: 'Done', icon: 'done' },
];

/** Steps for a screen; `done` puts the current step on "Done" (verified only). */
export function providerSteps(screen: Screen, done = false, onNavigate?: (screen: Screen) => void): Step[] {
  const at = done ? 'done' : screen;
  const current = STEPS.findIndex((s) => s.key === at);
  return STEPS.map((s, i) => ({
    key: s.key,
    label: s.label,
    icon: s.icon,
    state: i < current ? 'done' : i === current ? 'current' : 'todo',
    onSelect: onNavigate && i !== current && s.key !== 'done' && s.key !== screen ? () => onNavigate(s.key as Screen) : undefined,
  }));
}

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
  /** The execution is verified: the stepper stands on "Done". */
  done?: boolean;
  children: ReactNode;
}

export function Page({ screen, breadcrumb, title, status, sub, actions, sample, showStepper = true, onNavigate, busy, done, children }: PageProps) {
  const steps = providerSteps(screen, done, onNavigate);
  return (
    <PageFrame
      stage={done ? 'done' : STAGE_OF[screen]}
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