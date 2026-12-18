// Loading, denied (CDenied), empty and load-error states of the client portal.
import { Button, Card, Notice, Skeleton } from '../../../ui/primitives/index.ts';
import { ClientPage } from '../shell.tsx';

export function LoadingScreen({ sample }: { sample: boolean }) {
  return (
    <ClientPage screen="request" stage="request" title="Loading your request" sample={sample} showStepper={false} busy>
      <div className="sela-split">
        <Card className="sela-split__main" title="Offer" aria-busy="true">
          <Skeleton width={96} height={28} />
          <Skeleton width="80%" />
          <Skeleton width="60%" />
        </Card>
        <Card as="aside" className="sela-split__side" title="Your request" aria-busy="true">
          <Skeleton width="90%" />
          <Skeleton width="70%" />
        </Card>
      </div>
    </ClientPage>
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
