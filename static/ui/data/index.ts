// Picks the data source for a Custom UI. Sample mode is the default outside Forge
// and whenever VITE_SELA_DATA=sample, so local dev never needs a Jira site.
import { createBridgeClient } from './bridge-client.ts';
import type { SampleScenario, SelaClient } from './contract.ts';
import { createSampleClient } from './sample-client.ts';
import { chooseDataMode, isInsideForge } from './mode.ts';

export * from './contract.ts';
export { createBridgeClient } from './bridge-client.ts';
export { chooseDataMode, isInsideForge } from './mode.ts';
export { createSampleClient, SAMPLE_CLIENT, SAMPLE_PROVIDER, SAMPLE_START } from './sample-client.ts';


const SCENARIOS: SampleScenario[] = ['atlas', 'empty', 'denied', 'money-hidden', 'dates-hidden'];

/** Client for this page load. `search` is location.search (?scenario=, ?request=). */
export function createClientForPage(search: string, env = import.meta.env.VITE_SELA_DATA as string | undefined): SelaClient {
  const params = new URLSearchParams(search);
  if (chooseDataMode(env, isInsideForge()) === 'sample') {
    const s = params.get('scenario') as SampleScenario | null;
    return createSampleClient({ scenario: s && SCENARIOS.includes(s) ? s : 'atlas' });
  }
  return createBridgeClient({ requestId: params.get('request') });
}
