/**
 * The contract shared by both ends of a frame. It follows Patchwork's
 * `/frame` and `/host`, so `@aprovan/patchwork` can replace this package.
 */

export interface Manifest {
  name: string;
  version: string;
  description?: string;
  platform: 'browser' | 'cli';
  image: string;
  /** Namespaces the frame may call. */
  services?: string[];
}

export type ServiceCall = (
  namespace: string,
  operation: string,
  args: Record<string, unknown>,
) => unknown | Promise<unknown>;

export interface FrameLimits {
  /** Largest call, in characters of JSON. */
  messageChars: number;
  /** Messages accepted per second. */
  perSecond: number;
  /** Calls in flight at once. */
  pending: number;
  maxHeight: number;
  readyMs: number;
}

export const DEFAULT_LIMITS: Readonly<FrameLimits> = {
  messageChars: 16_384,
  perSecond: 60,
  pending: 8,
  maxHeight: 4000,
  readyMs: 10_000,
};

export const SANDBOX = 'allow-scripts';
export const MAX_ERROR = 2000;
export const NAME = /^[A-Za-z_][\w.-]{0,63}$/;

export const namespaces = (services: readonly string[] = []) => [
  ...new Set(services.map((s) => s.split('.')[0]).filter(Boolean)),
];

/** Checks that `value` is a bare http(s) origin. */
export function origin(value: string): string {
  const url = new URL(value);
  if (url.origin !== value || !/^https?:$/.test(url.protocol))
    throw new Error(`Not an origin: ${value}`);
  return value;
}

export function manifestFor(name: string, services: string[] = []): Manifest {
  return { name, version: '0.0.0', platform: 'browser', image: 'react', services };
}
