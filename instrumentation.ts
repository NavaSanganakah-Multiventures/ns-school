/**
 * Runs once when the server starts.
 *
 * In the Worker, `WebSocket` is global, so @neondatabase/serverless works as-is.
 * Under plain `next dev` (Node), it is not — until Node 22 — so we load `ws`.
 * The specifier is held in a variable on purpose: bundlers must not pull `ws`
 * into the Worker bundle, and this branch never runs there.
 */
export async function register() {
  if (typeof globalThis.WebSocket !== 'undefined') return;
  if (typeof process === 'undefined' || !process.versions?.node) return;
  try {
    const specifier = 'ws';
    const mod = (await import(/* webpackIgnore: true */ specifier)) as { default?: unknown };
    (globalThis as unknown as { WebSocket: unknown }).WebSocket = mod.default ?? mod;
  } catch {
    console.warn('[db] No WebSocket implementation; use Node 22+ or `npm run preview`.');
  }
}
