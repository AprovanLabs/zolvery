// Shared entries of judged boards, showcases of past ones, and challenges.
import {
  CHALLENGES,
  challengeBoard,
  dailyAction,
  type EntryDesk,
  entryPath,
  offered,
  type SharedEntry,
  type StartMatch,
} from 'zolvery/platform';
import { ApiFailure, api } from '../app/api';
import { defineFeature, type GameSlot, type Slots } from '../app/features';
import { later } from '../app/later';
import { wayBack } from '../app/router';
import { type HostSource, Unavailable } from '../app/sources';
import { later as page, Strip } from '../app/ui';
import { arrivalsFor } from '../boards/arrivals';
import { liveHost, liveOf, needsTerms, start } from '../boards/live';
import { playPath } from '../play/model';
import { entryApi, linkIn } from './paths';
import { ShareEntry } from './Share';

const gone = () => new Unavailable('That entry is gone', 'It may have been taken down.');

// One match is on screen at a time.
let shown = { match: '', by: '' };

const challenge: HostSource = {
  id: CHALLENGES,
  label: 'Challenge',
  offers: (game, actor) =>
    !game.hidden && !!challengeBoard(game.manifest) && offered(actor, dailyAction(actor), game),
  linked: (game, query) => {
    const link = linkIn(query);
    const to = link ? entryPath(link) : playPath(game.slug);
    // A challenge begun in a showcase leads back there.
    const back = wayBack({ to, label: 'Back' }, (path) =>
      /^\/(play|boards|e)\//.test(path) ? 'Back' : null,
    );
    const entry = !!link && back.to.startsWith('/e/');
    return { ...back, more: entry ? 'Back to the entry' : 'Back' };
  },
  async ahead(_, { query }) {
    const link = linkIn(query);
    if (!link) return 'closed';
    const e = await api<SharedEntry>(entryApi(link)).catch(() => null);
    if (!e?.playable) return 'closed';
    return e.played ? 'begun' : 'new';
  },
  async open(game, { query, onError }) {
    const link = linkIn(query);
    if (!link) throw gone();
    const body: StartMatch = { game: game.slug, challenge: link, ...arrivalsFor(game.slug) };
    try {
      const [m, e] = await Promise.all([
        start(body),
        api<SharedEntry>(entryApi(link)).catch(() => null),
      ]);
      shown = { match: m.id, by: e?.name ?? '' };
      return {
        host: liveHost(m, onError, undefined, true),
        frame: m.frame,
        version: m.version,
        again: false,
      };
    } catch (e) {
      if (e instanceof ApiFailure && e.code === 'terms')
        throw needsTerms('Other players made these entries.');
      if (e instanceof ApiFailure && e.status === 404) throw gone();
      if (e instanceof ApiFailure && e.status === 403)
        throw new Unavailable("You can't play this one", `${e.message}.`);
      throw e;
    }
  },
};

function Banner({ host, mode }: GameSlot) {
  const live = liveOf(host);
  if (mode !== CHALLENGES || !live || live.id !== shown.match) return null;
  return <Strip end="Just for fun">{shown.by ? `${shown.by}'s entry` : 'Shared entry'}</Strip>;
}

const Showcase = later(() => import('./parts').then((m) => m.Showcase));
const After = later(() => import('./parts').then((m) => m.AfterChallenge));

const AfterChallenge = (props: Slots['game.result']) =>
  props.mode === CHALLENGES ? <After key={props.host.id} {...props} /> : null;

export default defineFeature({
  routes: [{ path: '/e/:link', component: page(() => import('./parts').then((m) => m.EntryPage)) }],
  sources: [challenge],
  slots: {
    'board.share': [{ component: ShareEntry }],
    'board.showcase': [{ component: Showcase }],
    'game.banner': [{ component: Banner }],
    'game.result': [{ component: AfterChallenge }],
  },
  moderation: [
    {
      area: 'entries',
      component: later(() => import('./Review').then((m) => m.ReviewDesk)),
      waiting: async () => (await api<EntryDesk>('/showcase/review')).waiting.length,
    },
    {
      area: 'catalog',
      order: 20,
      component: later(() => import('./parts').then((m) => m.Arrivals)),
    },
  ],
});
