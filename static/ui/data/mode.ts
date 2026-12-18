// Data-mode detection, kept apart from the adapters so a page can pick a mode
// without bundling the in-memory sample eagerly (the client portal loads it lazily).

/** True inside a Forge Custom UI iframe, where the host injects the bridge. */
export function isInsideForge(win: unknown = typeof window === 'undefined' ? undefined : window): boolean {
  return !!(win && typeof win === 'object' && '__bridge' in win && (win as { __bridge?: unknown }).__bridge);
}

export function chooseDataMode(env: string | undefined, insideForge: boolean): 'sample' | 'live' {
  if (env === 'sample' || !insideForge) return 'sample';
  return 'live';
}
