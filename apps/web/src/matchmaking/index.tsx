import type { ComponentType } from 'react';
import {
  hasAccount,
  MATCHMAKING_FLAG,
  MATCHMAKING_PATH,
  matchGame,
  needsPlan,
  plansOf,
  upgradeFor,
} from 'zolvery/platform';
import { useSession } from '../app/api';
import { defineFeature, type Slots } from '../app/features';
import { host } from '../app/host';
import { usePath } from '../app/router';
import { later, Missing } from '../app/ui';
import { useOffered, useSeeker } from './store';

const Room = later(() => import('./Room').then((m) => m.Room));

function RoomPage() {
  const { flags } = useSession();
  return flags?.includes(MATCHMAKING_FLAG) && !host.chat ? <Room /> : <Missing />;
}

/** Loads a part only where matchmaking is offered. */
function part<P extends object>(
  load: (m: typeof import('./around')) => ComponentType<P>,
  shows: (p: P) => boolean = () => true,
) {
  const Part = later<P>(() => import('./around').then(load), null);
  return (props: P) => {
    const on = useOffered();
    const { actor, signIn } = useSession();
    const seeker = useSeeker();
    // Visitors are invited to sign in for it.
    // The room explains a plan that is missing, unless that offer is kept quiet.
    const quiet =
      needsPlan(actor, 'table.seek') &&
      !(plansOf(actor).upsells.seek && upgradeFor(actor, 'table.seek'));
    const may = !quiet && (!!seeker || (!hasAccount(actor) && !actor.hidden && !!signIn));
    return on && may && shows(props) ? <Part {...props} /> : null;
  };
}

const Follow = later<{ who: string }>(() => import('./around').then((m) => m.Follow), null);

function Overlay() {
  const who = useSeeker();
  const path = usePath();
  return who && !/^\/(embed|widget|chat)(\/|$)/.test(path) ? <Follow key={who} who={who} /> : null;
}

function Privacy({ matchmaking, matchmakingOnWeb }: Slots['privacy.section']) {
  if (!matchmaking) return null;
  return (
    <>
      <h3>Finding players</h3>
      {matchmakingOnWeb && (
        <p>
          Finding players is available only on the website for now, and so are notifications that we
          found players for you. Games it starts are ordinary tables, so you can keep playing them
          in the app.
        </p>
      )}
      <p>
        When you look for players, we store the games and preferences you chose, such as the level
        you gave yourself, with your account and the time you started. We use them only to seat you
        with other players. While you look, our server holds in memory when your page last checked
        in.
      </p>
      <p>
        Other signed-in players see how many people are looking and which games they picked, without
        names. Nobody else sees the level you chose. Names and profile pictures appear once a game
        starts, and the people you're matched with see yours as at any other table. We never match
        you with someone you blocked or who blocked you. Most of these games run on our server.
        Either way, other players don't see your IP address.
      </p>
      <p>
        Real-time games such as Hockey are included only if you choose them. One player's device
        runs the game, and our server passes the game's messages between players without storing
        them. Your device doesn't connect to the other player's. These games are stored like other
        real-time games online. While one is on, our server notes in memory whether your page is
        open and in view, so a game someone leaves can end.
      </p>
      <p>
        Leaving deletes your search. When a search ends by itself or finds a game, we keep how it
        ended for about a day, or until you start another or delete your account. The game itself is
        kept like any other match, with a note that we found the players for it. We use that note to
        keep those players from inviting each other to other games or to private games, unless they
        also played together some other way or became friends. Your device remembers your last
        choices and the last matched game it showed you.
      </p>
    </>
  );
}

export default defineFeature({
  routes: [{ path: MATCHMAKING_PATH, component: RoomPage }],
  slots: {
    'app.overlay': [{ component: Overlay }],
    'home.sections': [
      {
        order: -9,
        component: part(
          (m) => m.Entry,
          (p) => p.games.length > 0,
        ),
      },
    ],
    'tables.more': [{ component: part((m) => m.Entry) }],
    'setup.lobby': [
      {
        component: part(
          (m) => m.FromGame,
          (p) => !!matchGame(p.game),
        ),
      },
    ],
    'privacy.section': [{ order: 4, component: Privacy }],
  },
});
