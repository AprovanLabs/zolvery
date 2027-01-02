// What core tells whoever measures the server. Telemetry listens here.
import { readFileSync } from 'node:fs';
import type { IncomingMessage } from 'node:http';
import type { Actor } from 'zolvery/platform';
import type { Route } from './http';

export const FAULTS = ['unexpected', 'storage', 'busy', 'rules'] as const;
/** Why a request failed on the server's side. */
export type Fault = (typeof FAULTS)[number];

/** A request being handled. */
export interface Observed {
  req: IncomingMessage;
  /** The route that matched, or null for files of the app and unknown addresses. */
  route: Route | null;
  actor: Actor | null;
  fault: Fault | null;
  /** When handling began, from `performance.now()`. */
  since: number;
}

export interface RulesRun {
  since: number;
  /** Milliseconds spent waiting for the worker and running in it. */
  waited: number;
  ran: number;
  /** True for work that lets players' moves go first. */
  behind: boolean;
  /** The kind of failure, or null. */
  failed: string | null;
}

export interface Observer {
  /** Runs the work of a matched route. */
  request<T>(o: Observed & { route: Route }, work: () => Promise<T>): Promise<T>;
  /** Hears how a request ended. */
  end(o: Observed, status: number): void;
  /** A request was turned away before handling. */
  turnedAway(why: 'busy' | 'limited'): void;
  /** A WebSocket opened. Returns what hears it close. */
  opened(): () => void;
  /** Runs one turn of a feature's recurring work. */
  job(feature: string, work: () => void | Promise<void>): Promise<void>;
  /** Called when a run of the rules is asked for. Returns what hears how it went. */
  rules(): ((r: RulesRun) => void) | undefined;
}

/** Memory the server holds that the system can't drop, which is what a container's limit counts. */
export function heldBytes(): number {
  try {
    const anon = /^RssAnon:\s+(\d+)/m.exec(readFileSync('/proc/self/status', 'utf8'));
    if (anon) return Number(anon[1]) * 1024;
  } catch {}
  return process.memoryUsage.rss();
}

/** Lets `end` hear how requests end, beside whoever observes already. */
export function onEnded(app: { observer: Observer | null }, end: Observer['end']) {
  const was = app.observer;
  app.observer = {
    request: (o, work) => (was ? was.request(o, work) : work()),
    end(o, status) {
      was?.end(o, status);
      end(o, status);
    },
    turnedAway: (why) => was?.turnedAway(why),
    opened: () => was?.opened() ?? (() => {}),
    job: async (feature, work) => (was ? was.job(feature, work) : work()),
    rules: () => was?.rules(),
  };
}
