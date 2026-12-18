// Data source for the client portal. Outside Forge (or with VITE_SELA_DATA=sample)
// it loads the in-memory sample lazily, so the live portal bundle never runs the
// sample server; inside Forge it calls the resolver over @forge/bridge.
import { createBridgeClient } from '../../ui/data/bridge-client.ts';
import type { ClientPortal, SampleScenario } from '../../ui/data/contract.ts';
import { chooseDataMode, isInsideForge } from '../../ui/data/mode.ts';

export const CLIENT_SCENARIOS: SampleScenario[] = [
  'atlas',
  'two-options',
  'waiting',
  'expired',
  'stale',
  'accepted',
  'confirmed',
  'verified',
  'denied',
];

/** Request id from ?request=, else the portal request the page is shown on. */
async function portalRequestId(params: URLSearchParams): Promise<string | null> {
  const fromUrl = params.get('request');
  if (fromUrl) return fromUrl;
  try {
    const { view } = await import('@forge/bridge');
    const ctx = (await view.getContext()) as { extension?: { request?: { key?: string } } };
    // The resolver maps the portal request key to the Sela request (N1 checks apply there).
    return ctx.extension?.request?.key ?? null;
  } catch {
    return null;
  }
}

export async function createPortalForPage(
  search: string,
  env = import.meta.env.VITE_SELA_DATA as string | undefined,
): Promise<ClientPortal> {
  const params = new URLSearchParams(search);
  if (chooseDataMode(env, isInsideForge()) === 'sample') {
    const { createSampleClient } = await import('../../ui/data/sample-client.ts');
    const s = params.get('scenario') as SampleScenario | null;
    return createSampleClient({ scenario: s && CLIENT_SCENARIOS.includes(s) ? s : 'atlas' });
  }
  return createBridgeClient({ requestId: await portalRequestId(params) });
}
