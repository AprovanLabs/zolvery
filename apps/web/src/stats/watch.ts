// Counts from the game page.
import {
  type Activity,
  type Actor,
  can,
  type GameDetail,
  hasAccount,
  type LiveMatch,
} from 'zolvery/platform';
import type { MatchWatch } from '../app/features';
import { followPlay, noise } from '../app/progress';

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
      if (!(local || guest)) return undefined;
      // A match continued from before was counted then.
      return followPlay(host, (kind) => {
        if (kind !== 'resume' || counts) tell({ kind });
      });
    },
    fail(source, error, host) {
      // The server records failures in the rules it runs.
      if (!game.ownerId || failed || (source === 'rules' && !local)) return;
      if (noise(error)) return;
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
