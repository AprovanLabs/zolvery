import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import type { Session } from 'zolvery/platform';

export class ApiFailure extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

/** Calls the JSON API. A body makes it a POST. */
export async function api<T>(
  path: string,
  body?: unknown,
  method = body === undefined ? 'GET' : 'POST',
): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      method,
      headers: body === undefined ? undefined : { 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiFailure(0, "Can't reach Zolvery. Check your connection.");
  }
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new ApiFailure(res.status, data?.error ?? 'Something went wrong');
  return data as T;
}

export type Loaded<T> =
  { status: 'loading' } | { status: 'error'; error: Error } | { status: 'ready'; data: T };

/**
 * Runs `load` whenever `key` changes. With `keep`, earlier data stays shown
 * while newer data loads.
 */
export function useLoad<T>(
  key: string,
  load: () => Promise<T>,
  { keep = false } = {},
): Loaded<T> & { retry: () => void } {
  const [attempt, setAttempt] = useState(0);
  const id = `${key}#${attempt}`;
  const [state, setState] = useState<{ id: string; value: Loaded<T> }>();
  useEffect(() => {
    let live = true;
    load().then(
      (data) => live && setState({ id, value: { status: 'ready', data } }),
      (error) => live && setState({ id, value: { status: 'error', error } }),
    );
    return () => {
      live = false;
    };
  }, [id]);
  const retry = useCallback(() => setAttempt((n) => n + 1), []);
  const shown = state && (state.id === id || (keep && state.value.status === 'ready'));
  return { ...(shown ? state.value : { status: 'loading' as const }), retry };
}

export const useApi = <T>(path: string) => useLoad(path, () => api<T>(path));

export const SessionContext = createContext<(Session & { refresh: () => Promise<void> }) | null>(
  null,
);

export function useSession() {
  const s = useContext(SessionContext);
  if (!s) throw new Error('No session');
  return s;
}
