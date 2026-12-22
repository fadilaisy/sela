// Loading state (P2Loading): skeleton rows plus a plain-language progress list. The
// header keeps the loaded page's geometry (a summary line and the stage stepper with
// no current step), so the skeleton cross-fades into the content without a jump.
import { Card, PageFrame, Skeleton, type Step } from '../../../ui/primitives/index.ts';
import { providerSteps } from '../shell.tsx';

const WIDTHS = [140, 120, 112, 96, 128, 116, 104, 120];
const STEPS: Step[] = providerSteps('overview').map((s) => ({ ...s, state: 'todo' }));

export function LoadingScreen({ sample }: { sample: boolean }) {
  return (
    <PageFrame stage="whatif" breadcrumb="Sela" title="Loading the release" sub={<Skeleton width={320} />} steps={STEPS} sample={sample} busy>
      <div className="sela-split">
        <Card flush title="Launch scope" className="sela-split__main" aria-busy="true">
          <div className="sela-rows">
            {WIDTHS.map((w, i) => (
              <div key={i} className="sela-row">
                <span className="sela-row__name">
                  <Skeleton width={w} />
                  <Skeleton width={56} height={8} />
                </span>
                <Skeleton width={64} />
                <Skeleton width={88} />
              </div>
            ))}
          </div>
        </Card>
        <Card as="aside" title="Finding options" className="sela-split__side">
          <ol className="sela-progress" aria-live="polite">
            <li>Reading the release and its features</li>
            <li>Loading hours left and the daily plan</li>
            <li>Trying scope changes that fit</li>
          </ol>
        </Card>
      </div>
    </PageFrame>
  );
}
