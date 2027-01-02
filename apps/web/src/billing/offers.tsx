// Quiet mentions of a plan around games.
import { useEffect, useState } from 'react';
import { countsGame, type Entitlement, hasAccount, hasArchive, leftWords } from 'zolvery/platform';
import { useLoad, useSession } from '../app/api';
import { offersUpgrade } from '../app/entitlements';
import type { GameSlot, Slots } from '../app/features';
import { useObservation } from '../app/GameFrame';
import { recall, remember } from '../app/memory';
import { liveOf } from '../boards/live';
import { gamesToday } from './games';
import { Upgrade } from './upgrade';

const QUIET = 'plans.quiet';
const WEEK = 7 * 86_400_000;

function useGamesLeft(game: GameSlot['game']) {
  const { actor, day } = useSession();
  return useLoad(`games:${actor.id}:${actor.plan}:${game.slug}:${day}`, () =>
    gamesToday(actor, day),
  );
}

function GamesLeft({ game }: { game: GameSlot['game'] }) {
  const got = useGamesLeft(game);
  if (got.status !== 'ready' || !got.data) return null;
  const { used, most, items } = got.data;
  const left = Math.max(0, most - used);
  if (items?.includes(game.slug) || left > 2) return null;
  return (
    <p className="hint upgrade-line">
      {leftWords('games.daily', left, most)} <Upgrade action="games.daily" optional />
    </p>
  );
}

/** On a game's setup screen, once few of today's games are left. */
export function BeforeGame({ game }: GameSlot) {
  const { actor } = useSession();
  return countsGame(actor, game) && offersUpgrade(actor, 'games.daily') ? (
    <GamesLeft game={game} />
  ) : null;
}

function Nudge({ action, lead }: { action: Entitlement; lead: string }) {
  const [quiet, setQuiet] = useState(false);
  // Shown at most once a week, whether or not it is waved away.
  useEffect(() => remember(QUIET, Date.now() + WEEK), []);
  if (quiet) return null;
  return (
    <p className="upgrade-nudge">
      {lead} <Upgrade action={action} optional="result" />{' '}
      <button type="button" className="upgrade-later" onClick={() => setQuiet(true)}>
        Not now
      </button>
    </p>
  );
}

function LastGame({ game }: { game: GameSlot['game'] }) {
  const got = useGamesLeft(game);
  if (got.status !== 'ready' || !got.data || got.data.used < got.data.most) return null;
  return <Nudge action="games.daily" lead="That was your last new game today." />;
}

/** Under a result, now and then. */
export function AfterGame({ game, host }: Slots['game.result']) {
  const { actor } = useSession();
  const { result } = useObservation(host);
  const [due] = useState(() => (recall<number>(QUIET) ?? 0) < Date.now());
  if (!result || !due || !hasAccount(actor)) return null;
  const live = liveOf(host);
  if (live?.daily && !live.archived && hasArchive(game.manifest))
    return offersUpgrade(actor, 'archive.days', 'result') ? (
      <Nudge action="archive.days" lead="Want more?" />
    ) : null;
  return !live?.daily &&
    countsGame(actor, game) &&
    offersUpgrade(actor, 'games.daily', 'result') ? (
    <LastGame game={game} />
  ) : null;
}
