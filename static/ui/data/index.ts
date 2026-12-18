// Picks the data source for a Custom UI. Sample mode is the default outside Forge
// and whenever VITE_SELA_DATA=sample, so local dev never needs a Jira site.
import { createBridgeClient } from './bridge-client.ts';
import type { SampleScenario, SelaClient } from './contract.ts';
import { createSampleClient } from './sample-client.ts';
import { chooseDataMode, isInsideForge } from './mode.ts';
import { pageSampleOptions } from './shared-sample.ts';

export * from './contract.ts';
export { createBridgeClient } from './bridge-client.ts';
export { chooseDataMode, isInsideForge } from './mode.ts';
export { createSampleClient, SAMPLE_CLIENT, SAMPLE_PROVIDER, SAMPLE_START } from './sample-client.ts';


const SCENARIOS: SampleScenario[] = ['atlas', 'empty', 'denied', 'money-hidden', 'dates-hidden'];

/**
 * Client for this page load. `search` is location.search (?scenario=, ?request=; in
 * sample mode also ?today= and ?reset=1). The sample is shared with the client portal
 * on the same origin (shared-sample.ts); `today` defaults to VITE_SELA_SAMPLE_TODAY.
 */
export function createClientForPage(
  search: string,
  env = import.meta.env.VITE_SELA_DATA as string | undefined,
  today = import.meta.env.VITE_SELA_SAMPLE_TODAY as string | undefined,
): SelaClient {
  const params = new URLSearchParams(search);
  if (chooseDataMode(env, isInsideForge()) === 'sample') {
    const s = params.get('scenario') as SampleScenario | null;
    return createSampleClient(pageSampleOptions(params, s && SCENARIOS.includes(s) ? s : 'atlas', today));
  }
  return createBridgeClient({ requestId: params.get('request') });
}
