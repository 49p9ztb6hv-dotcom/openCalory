/**
 * Lightweight zero-dependency server-only runtime guard.
 * Prevents accidental browser-bundle execution of server-only modules
 * while allowing Vitest (NODE_ENV === 'test') to unit-test server logic in jsdom.
 */
export function assertServerOnly(moduleName: string): void {
  if (typeof window !== 'undefined' && process.env.NODE_ENV !== 'test') {
    throw new Error(
      `[openCalory] Server-only module "${moduleName}" cannot be imported in a browser bundle.`
    );
  }
}
