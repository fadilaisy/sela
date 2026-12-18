// Client page chrome: the shared PageFrame with the client stepper
// "1 Request · 2 Compare · 3 Accept · 4 Result" and the stage colour of each screen
// (SPEC stage table, PILOT emphasis rules).
import type { ReactNode } from 'react';
import { PageFrame, type StageName, type Step } from '../../ui/primitives/index.ts';

export type Screen = 'request' | 'compare' | 'counter' | 'accept' | 'result' | 'withdraw';
/** Screens shown in the stepper; the others sit under one of these steps. */
type StepScreen = 'request' | 'compare' | 'accept' | 'result';

const STEP_OF: Record<Screen, StepScreen> = {
  request: 'request',
  withdraw: 'request',
  compare: 'compare',
  counter: 'compare',
  accept: 'accept',
  result: 'result',
};

const STEPS: { screen: StepScreen; label: string }[] = [
  { screen: 'request', label: 'Request' },
  { screen: 'compare', label: 'Compare' },
  { screen: 'accept', label: 'Accept' },
  { screen: 'result', label: 'Result' },
];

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
  children,
}: ClientPageProps) {
  const current = STEPS.findIndex((s) => s.screen === STEP_OF[screen]);
  const steps: Step[] = STEPS.map((s, i) => ({
    key: s.screen,
    label: s.label,
    state: i < current ? 'done' : i === current ? 'current' : 'todo',
    onSelect: onNavigate && reachable[s.screen] && s.screen !== screen ? () => onNavigate(s.screen) : undefined,
  }));
  return (
    <PageFrame
      stage={stage}
      breadcrumb={breadcrumb}
      title={title}
      status={status}
      sub={sub}
      sample={sample}
      steps={showStepper ? steps : undefined}
      busy={busy}
      focusTitle
    >
      {children}
    </PageFrame>
  );
}
