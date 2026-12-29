export interface ClientErrorRecord {
  id: string;
  ts: string;
  kind: 'error' | 'unhandledrejection';
  name: string;
  message: string;
  route: string;
}

const MAX_CLIENT_ERRORS = 30;
const errorBuffer: ClientErrorRecord[] = [];
let cachedErrorSnapshot: ClientErrorRecord[] = [];
const listeners = new Set<() => void>();

function sanitizeClientMessage(raw: unknown): string {
  const text =
    raw instanceof Error
      ? raw.message
      : typeof raw === 'string'
        ? raw
        : 'Unknown client error';
  return text
    .replace(/Bearer\s+\S+/gi, 'Bearer [redacted]')
    .replace(/([?&](?:token|key|api_?key|secret|passphrase)=)[^&\s]+/gi, '$1[redacted]')
    .slice(0, 240);
}

function recordClientError(kind: ClientErrorRecord['kind'], err: unknown): void {
  const name =
    err instanceof Error && err.name
      ? err.name.slice(0, 64)
      : kind === 'unhandledrejection'
        ? 'UnhandledRejection'
        : 'Error';
  const entry: ClientErrorRecord = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    ts: new Date().toISOString(),
    kind,
    name,
    message: sanitizeClientMessage(err),
    route: typeof window !== 'undefined' ? window.location.pathname : '/',
  };
  errorBuffer.push(entry);
  if (errorBuffer.length > MAX_CLIENT_ERRORS) {
    errorBuffer.shift();
  }
  cachedErrorSnapshot = errorBuffer.slice();
  for (const listener of listeners) listener();
}

export function getClientErrorBuffer(): ClientErrorRecord[] {
  return cachedErrorSnapshot;
}

export function clearClientErrorBuffer(): void {
  errorBuffer.length = 0;
  cachedErrorSnapshot = [];
  for (const listener of listeners) listener();
}

export function subscribeClientErrors(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function installClientErrorCapture(): () => void {
  if (typeof window === 'undefined') return () => {};
  const onError = (ev: ErrorEvent) => {
    recordClientError('error', ev.error ?? ev.message);
  };
  const onRejection = (ev: PromiseRejectionEvent) => {
    recordClientError('unhandledrejection', ev.reason);
  };
  window.addEventListener('error', onError);
  window.addEventListener('unhandledrejection', onRejection);
  return () => {
    window.removeEventListener('error', onError);
    window.removeEventListener('unhandledrejection', onRejection);
  };
}
