// Loading, denied (CDenied), empty and load-error states of the client portal.
import { Button, Card, Notice, PageFrame, Skeleton, type Step } from '../../../ui/primitives/index.ts';
import { ClientPage } from '../shell.tsx';

const STEPS: Step[] = ['Request', 'Compare', 'Accept', 'Result'].map((label) => ({ key: label, label, state: 'todo' }));

/**
 * Same geometry as C1 (summary line, stepper, one centered card with a big price,
 * facts and milestones), so the skeleton cross-fades into the request without a jump.
 */
export function LoadingScreen({ sample }: { sample: boolean }) {
  return (
    <PageFrame
      stage="request"
      breadcrumb="Help center / My requests"
      title="Loading your request"
      sub={<Skeleton width={280} />}
      steps={STEPS}
      sample={sample}
      busy
    >
      <div className="sela-center">
        <Card className="sela-contract" title="Offer" aria-busy="true">
          <Skeleton width={120} height={40} />
          <Skeleton width="60%" />
          <Skeleton width="80%" />
          <Skeleton width="70%" />
          <div className="sela-contract__section">
            <Skeleton width={200} height={16} />
            <Skeleton width="50%" />
            <Skeleton width="40%" />
            <Skeleton width="45%" />
          </div>
        </Card>
      </div>
    </PageFrame>
  );
}

/** Same message for unknown ids and other clients' requests, so nothing leaks (F10, T10). */
export function DeniedScreen({ sample }: { sample: boolean }) {
  return (
    <ClientPage screen="request" stage="request" title="We can't show this request" sample={sample} showStepper={false}>
      <Card>
        <p>It may not exist, or it isn't shared with you. If someone sent you this link, ask them to check it.</p>
      </Card>
    </ClientPage>
  );
}

export function EmptyScreen({ sample }: { sample: boolean }) {
  return (
    <ClientPage screen="request" stage="request" title="No change request here" sample={sample} showStepper={false}>
      <Card>
        <p>This ticket has no Sela change request. When you ask your provider for a change, it shows up here with its offer.</p>
      </Card>
    </ClientPage>
  );
}

export function LoadErrorScreen({ sample, message, onRetry }: { sample: boolean; message: string; onRetry: () => void }) {
  return (
    <ClientPage screen="request" stage="request" title="Sela couldn't load this request" sample={sample} showStepper={false}>
      <Notice tone="warning" title="Nothing was changed" action={<Button onClick={onRetry}>Try again</Button>}>
        {message}
      </Notice>
    </ClientPage>
  );
}
