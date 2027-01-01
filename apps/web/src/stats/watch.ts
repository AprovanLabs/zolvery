// Counts from the game page.
import {
  type Activity,
  type Actor,
  can,
  type GameDetail,
  hasAccount,
  type LiveMatch,
} from 'zolvery/platform';
import { ExecError, type LocalHost, type MatchHost } from 'zolvery/runtime';
import type { MatchWatch } from '../app/features';

/** Failures that say more about the connection or the device than about the game. */
const NOISE = /took too long to start|The widget was closed|needs one person per device/;

let sent: Promise<unknown> = Promise.resolve();
/** Resolves once every count sent so far has arrived or failed. */
export const reported = () => sent;

function send(slug: string, body: Activity) {
  // One at a time, so a start arrives before its finish.
  // Plain fetch: a lost count shouldn't mark the app as offline.
  sent = sent.then(() =>
    fetch(`/api/games/${encodeURIComponent(slug)}/activity`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
      keepalive: true,
    }).catch(() => {}),
  );
}

const moved = (host: MatchHost) => {
  const log = (host as Partial<LocalHost>).log;
  if (!log) return host.get().seq > 0;
  const seats = host.get().seats;
  return log.some((m) => seats[m.seat]?.local);
};

export function watchGame(
  game: GameDetail,
  mode: string,
  tell: (a: Activity) => void = (a) => send(game.slug, a),
  actor?: Actor,
): MatchWatch | null {
  const local = mode === 'local';
  // Signed-in play of any game counts toward its place in the catalog.
  const counts = local && !!actor && can(actor, 'game.count', game);
  if (game.hidden || (!game.ownerId && !counts)) return null;
  // The server leaves daily matches begun without an account out of its own counts.
  const guest = mode === 'daily' && !!actor && !hasAccount(actor);
  let failed = false;
  return {
    open(host) {
      if (!(local || guest) || host.get().result) return undefined;
      // A match continued from before was counted then.
      let started = moved(host);
      if (started && counts) tell({ kind: 'resume' });
      let over = false;
      // A play counts from the player's first move, or the start of a real-time run.
      const start = () => {
        if (started) return;
        started = true;
        tell({ kind: 'start' });
      };
      const run = host.run;
      if (run)
        host.run = {
          ...run,
          begin() {
            start();
            return run.begin();
          },
          finish: (tape, marks) => run.finish(tape, marks),
        };
      const off = host.subscribe(() => {
        if (over) return;
        const done = !!host.get().result;
        if (done || moved(host)) start();
        if (done) {
          over = true;
          tell({ kind: 'finish' });
        }
      });
      return () => {
        off();
        if (run) host.run = run;
      };
    },
    fail(source, error, host) {
      // The server records failures in the rules it runs.
      if (!game.ownerId || failed || (source === 'rules' && !local)) return;
      if (error instanceof ExecError && (error.kind === 'busy' || error.kind === 'engine')) return;
      if (NOISE.test(error.message)) return;
      failed = true;
      const live = (host as { live?: LiveMatch } | null)?.live;
      tell({
        kind: 'error',
        source,
        message: error.message.slice(0, 300),
        version: live?.version ?? game.version,
      });
    },
  };
}
