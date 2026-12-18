// Browser stand-in for the one node:crypto export the shared consent module uses.
// Vite aliases node:crypto to this file in the Custom UI builds only.
export function randomUUID(): string {
  return globalThis.crypto.randomUUID();
}
