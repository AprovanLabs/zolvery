// Quiet mentions of a plan around games.
import { useEffect, useState } from 'react';
import {
  countsGame,
  hasAccount,
  hasArchive,
  type Perk,
  plansOf,
  upgradeFor,
  upgradeLimit,
  upgradeName,
} from 'zolvery/platform';
import { useLoad, useSession } from '../app/api';
import type { GameSlot, Slots } from '../app/features';
import { plural } from '../app/format';
import { useObservation } from '../app/GameFrame';
import { recall, remember } from '../app/memory';
import { Slot } from '../app/registry';
import { previews } from '../app/shell';
import { liveOf } from '../boards/live';
import { gamesToday } from './games';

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
  const { played, most } = got.data;
  const left = Math.max(0, most - played.length);
  if (played.includes(game.slug) || left > 2) return null;
  return (
    <p className="hint upgrade-line">
      {left
        ? `You can start ${plural(left, 'more game')} today.`
        : `You've played today's ${plural(most, 'game')}.`}{' '}
      <Slot name="upgrade" props={{ action: 'dailyGames', at: 'games' }} />
    </p>
  );
}

/** On a game's setup screen, once few of today's games are left. */
export function BeforeGame({ game }: GameSlot) {
  const { actor } = useSession();
  return previews() && countsGame(actor, game) && upgradeFor(actor, 'dailyGames') ? (
    <GamesLeft game={game} />
  ) : null;
}

function Nudge({ action, note }: { action: Perk; note: string }) {
  const [quiet, setQuiet] = useState(false);
  // Shown at most once a week, whether or not it is waved away.
  useEffect(() => remember(QUIET, Date.now() + WEEK), []);
  if (quiet) return null;
  return (
    <p className="upgrade-nudge">
      <Slot name="upgrade" props={{ action, note, at: 'result' }} />{' '}
      <button type="button" className="upgrade-later" onClick={() => setQuiet(true)}>
        Not now
      </button>
    </p>
  );
}

function LastGame({ game }: { game: GameSlot['game'] }) {
  const { actor } = useSession();
  const got = useGamesLeft(game);
  if (got.status !== 'ready' || !got.data || got.data.played.length < got.data.most) return null;
  const more = upgradeLimit(actor, 'dailyGames', 'dailyGames');
  return (
    <Nudge
      action="dailyGames"
      note={`That was your last new game today. ${upgradeName(actor, 'dailyGames')} ${more === null ? 'has no limit' : `gives you ${more} a day`}.`}
    />
  );
}

/** Under a result, now and then. */
export function AfterGame({ game, host }: Slots['game.result']) {
  const { actor } = useSession();
  const { result } = useObservation(host);
  const [due] = useState(() => (recall<number>(QUIET) ?? 0) < Date.now());
  if (!result) return null;
  if (!due || !previews() || !hasAccount(actor) || actor.hidden) return null;
  if (!plansOf(actor).upsells.result) return null;
  const live = liveOf(host);
  if (live?.daily && !live.archived && hasArchive(game.manifest)) {
    if (upgradeFor(actor, 'archive.full'))
      return (
        <Nudge
          action="archive.full"
          note={`Want more? ${upgradeName(actor, 'archive.full')} opens every past puzzle.`}
        />
      );
    return null;
  }
  return !live?.daily && countsGame(actor, game) && upgradeFor(actor, 'dailyGames') ? (
    <LastGame game={game} />
  ) : null;
}
