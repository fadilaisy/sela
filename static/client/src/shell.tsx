// Client page chrome: the shared PageFrame with the client stepper
// "Request · Compare · Accept · Pending · Done" (with icons) and the stage colour of
// each screen (SPEC stage table, PILOT emphasis rules). "Pending" is C4 while the
// provider confirms and the changes are checked; "Done" only once they are verified.
import type { ReactNode } from 'react';
import { PageFrame, type StageIconName, type StageName, type Step } from '../../ui/primitives/index.ts';

export type Screen = 'request' | 'compare' | 'counter' | 'accept' | 'result' | 'withdraw';
/** Screens shown in the stepper; the others sit under one of these steps. */
type StepScreen = 'request' | 'compare' | 'accept' | 'result';
type StepKey = StepScreen | 'done';

const STEP_OF: Record<Screen, StepScreen> = {
  request: 'request',
  withdraw: 'request',
  compare: 'compare',
  counter: 'compare',
  accept: 'accept',
  result: 'result',
};

const STEPS: { key: StepKey; label: string; icon: StageIconName }[] = [
  { key: 'request', label: 'Request', icon: 'request' },
  { key: 'compare', label: 'Compare', icon: 'compare' },
  { key: 'accept', label: 'Accept', icon: 'offer' },
  { key: 'result', label: 'Pending', icon: 'confirm' },
  { key: 'done', label: 'Done', icon: 'done' },
];

/** Steps for a screen; `done` puts the current step on "Done" (verified only). */
export function clientSteps(
  screen: Screen,
  done = false,
  reachable: Partial<Record<StepScreen, boolean>> = {},
  onNavigate?: (screen: Screen) => void,
): Step[] {
  const at: StepKey = done ? 'done' : STEP_OF[screen];
  const current = STEPS.findIndex((s) => s.key === at);
  return STEPS.map((s, i) => ({
    key: s.key,
    label: s.label,
    icon: s.icon,
    state: i < current ? 'done' : i === current ? 'current' : 'todo',
    onSelect:
      onNavigate && s.key !== 'done' && i !== current && reachable[s.key] && s.key !== screen ? () => onNavigate(s.key as StepScreen) : undefined,
  }));
}

export interface ClientPageProps {
  screen: Screen;
  stage: StageName;
  breadcrumb?: ReactNode;
  title: ReactNode;
  status?: ReactNode;
  sub?: ReactNode;
  sample: boolean;
  showStepper?: boolean;
  /** Steps the client may open from here; others stay plain text. */
  reachable?: Partial<Record<StepScreen, boolean>>;
  onNavigate?: (screen: Screen) => void;
  busy?: boolean;
  /** Every change is verified: the stepper stands on "Done". */
  done?: boolean;
  children: ReactNode;
}

export function ClientPage({
  screen,
  stage,
  breadcrumb = 'Help center / My requests',
  title,
  status,
  sub,
  sample,
  showStepper = true,
  reachable = {},
  onNavigate,
  busy,
  done,
  children,
}: ClientPageProps) {
  return (
    <PageFrame
      stage={done ? 'done' : stage}
      breadcrumb={breadcrumb}
      title={title}
      status={status}
      sub={sub}
      sample={sample}
      steps={showStepper ? clientSteps(screen, done, reachable, onNavigate) : undefined}
      busy={busy}
      focusTitle
    >
      {children}
    </PageFrame>
  );
}
