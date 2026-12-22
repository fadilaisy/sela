// Error boundary around the live resolver operations (src/index.ts).
//
// Forge shows its "Allow access" prompt only when NeedsAuthenticationError leaves
// the resolver. Everyone who has not allowed Sela yet hits it on their first
// asUser() call, so swallowing it left them on a generic error with no way on.
// It grants nothing: after the prompt the operation runs again from the start,
// and the provider role check still decides (src/access/provider.ts).
import type { ApiResult } from '../shared/api.ts';

/** `name` of NeedsAuthenticationError in @forge/api (NEEDS_AUTHENTICATION_ERR). */
const NEEDS_AUTHENTICATION = 'NEEDS_AUTHENTICATION_ERR';

export async function guardOperation(
  op: string,
  run: () => Promise<ApiResult<unknown>>,
  log: (message: string) => void = console.error,
): Promise<ApiResult<unknown>> {
  try {
    return await run();
  } catch (e) {
    const err = e as Error | null | undefined;
    if (err?.name === NEEDS_AUTHENTICATION) throw e;
    // Logged without payloads or tokens; the caller sees a generic failure.
    log(`sela ${op} failed: ${err?.message ?? 'unknown error'}`);
    return { ok: false, error: { code: 'VALIDATION', message: 'Sela could not complete this action. Try again.' } };
  }
}
