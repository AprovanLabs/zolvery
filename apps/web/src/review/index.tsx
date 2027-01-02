// Private games, invitations to them, and review before they are listed.
import { type ComponentType, useState } from 'react';
import { can, offered, playersOf, type ReviewQueue } from 'zolvery/platform';
import { api, useLoad, useSession } from '../app/api';
import { defineFeature, type GameSlot, type Slots } from '../app/features';
import { moderationPath } from '../app/moderation';
import { admits } from '../app/shell';
import {
  BarButton,
  Dialog,
  GameIcon,
  later,
  Row,
  Rows,
  Section,
  Strip,
  TextButton,
} from '../app/ui';
import { playPath } from '../play/model';
import { reviews, sharedGames } from './data';
import { STATUS, subject } from './model';
import './review.css';

const quietLater = <P extends object>(load: () => Promise<ComponentType<P>>) => later(load, null);

const Invites = later(() => import('./share').then((m) => m.Invites));
const TableLink = quietLater(() => import('./share').then((m) => m.TableLink));
const Leave = quietLater(() => import('./share').then((m) => m.Leave));
const Delist = quietLater(() => import('./Decide').then((m) => m.DelistDialog));
const Queue = later(() => import('./Decide').then((m) => m.Queue));
const Unlisting = quietLater(() => import('./Unlisting').then((m) => m.UnlistDialog));
const UnlistedGames = later(() => import('./Unlisting').then((m) => m.UnlistedGames));
const Panel = later(() => import('./Panel').then((m) => m.Panel));

function Shared({ who }: { who: string }) {
  const list = useLoad(who, () => sharedGames.get(who), { renew: 0 });
  if (list.status !== 'ready' || !list.data.length) return null;
  return (
    <Section title="Shared with you" aside="Private">
      <Rows>
        {list.data.map((g) => (
          <Row
            key={g.slug}
            to={playPath(g.slug)}
            icon={<GameIcon src={g.icon} name={g.manifest.name} />}
            title={g.manifest.name}
            detail={`${g.ownerId === who ? 'Your game' : `By ${g.author}`} · ${playersOf(g.manifest).label}`}
          />
        ))}
      </Rows>
    </Section>
  );
}

function SharedGames() {
  const { actor, offline } = useSession();
  return actor.id && !offline ? <Shared who={actor.id} /> : null;
}

function InviteDialog({ game, onClose }: { game: GameSlot['game']; onClose: () => void }) {
  return (
    <Dialog title="Invite players" onClose={onClose}>
      <Invites slug={game.slug} name={game.manifest.name} />
    </Dialog>
  );
}

function UnlistControl({ game, onClose }: { game: GameSlot['game']; onClose: () => void }) {
  return <Unlisting game={game} onClose={onClose} done={() => location.reload()} />;
}

function PrivateNotice({ game }: Slots['game.notice']) {
  const { actor } = useSession();
  const [open, setOpen] = useState(false);
  if (!game.private) return null;
  if (game.unlisted) {
    const mod = can(actor, 'moderate');
    return (
      <>
        <Strip
          end={
            mod &&
            !game.heldForContent && <TextButton onClick={() => setOpen(true)}>Relist</TextButton>
          }
        >
          <span>
            <b>Unlisted</b> ·{' '}
            {game.heldForContent
              ? "Players' entries can't be public for now"
              : !mod
                ? 'A moderator hid this from players'
                : game.ownerId && game.ownerId !== actor.id
                  ? `Only moderators and ${game.author} can see this`
                  : 'Only moderators can see this'}
          </span>
        </Strip>
        {open && <UnlistControl game={game} onClose={() => setOpen(false)} />}
      </>
    );
  }
  const mine = admits(true, actor) && offered(actor, 'game.invite', game);
  return (
    <>
      <Strip end={mine && <TextButton onClick={() => setOpen(true)}>Invite players</TextButton>}>
        <span>
          <b>Not reviewed</b> ·{' '}
          {mine
            ? 'Only invited players can play'
            : game.invited
              ? `${game.author} shared this with you`
              : 'Only invited players can see this'}
        </span>
      </Strip>
      {open && <InviteDialog game={game} onClose={() => setOpen(false)} />}
    </>
  );
}

function Share({ game, table, primary }: Slots['game.share']) {
  const { actor } = useSession();
  const [open, setOpen] = useState(false);
  if (table) return <TableLink game={game} table={table} primary={primary} />;
  if (!offered(actor, 'game.invite', game)) return null;
  return (
    <>
      <BarButton
        aria-haspopup="dialog"
        icon="people"
        label="Invite"
        onClick={() => setOpen(true)}
      />
      {open && <InviteDialog game={game} onClose={() => setOpen(false)} />}
    </>
  );
}

/** Once a game is unlisted, the notice above it offers to relist it. */
function UnlistAction({ game }: GameSlot) {
  const { actor } = useSession();
  const [open, setOpen] = useState(false);
  if (game.private || !can(actor, 'moderate')) return null;
  return (
    <>
      <BarButton aria-haspopup="dialog" icon="block" label="Unlist" onClick={() => setOpen(true)} />
      {open && <UnlistControl game={game} onClose={() => setOpen(false)} />}
    </>
  );
}

function Actions({ game }: GameSlot) {
  const { actor } = useSession();
  const [open, setOpen] = useState(false);
  if (game.invited) return admits(true, actor) ? <Leave game={game} /> : null;
  if ((game.private && !game.unlisted) || !game.ownerId || !can(actor, 'moderate')) return null;
  return (
    <>
      <BarButton icon="lock" label="Delist" onClick={() => setOpen(true)} />
      {open && (
        <Delist slug={game.slug} onClose={() => setOpen(false)} done={() => location.reload()} />
      )}
    </>
  );
}

function Status({ game }: Slots['maker.game']) {
  const { actor } = useSession();
  const all = useLoad(actor.id ?? '', () => reviews.get(actor.id ?? ''));
  const s = all.status === 'ready' ? all.data[game.id] : undefined;
  if (!s || (s.status === 'approved' && (!game.listed || game.unlisted || s.kind === 'content')))
    return null;
  return (
    <small className="rv-status" data-status={s.status}>
      {s.status === 'delisted' ? STATUS.delisted : `${subject(s)}: ${STATUS[s.status]}`}
    </small>
  );
}

export default defineFeature({
  webOnly: true,
  routes: [
    { path: '/join/:token', component: later(() => import('./share').then((m) => m.JoinPage)) },
    {
      path: '/review/submit/:id',
      component: later(() => import('./Submit').then((m) => m.SubmitPage)),
    },
    {
      path: '/review/:id',
      component: later(() => import('./Review').then((m) => m.ReviewPage)),
      webOnly: 'staff',
    },
  ],
  alias: (path) => (path === '/review' ? moderationPath('reviews') : null),
  unlisted: (who) => sharedGames.get(who),
  moderation: [
    {
      area: 'reviews',
      component: Queue,
      waiting: async () => (await api<ReviewQueue>('/review')).open.length,
    },
    { area: 'catalog', component: UnlistedGames },
  ],
  slots: {
    'home.sections': [{ order: -5, component: SharedGames }],
    'game.share': [{ component: Share }],
    'game.notice': [{ component: PrivateNotice, webOnly: 'staff' }],
    'game.staff': [{ component: UnlistAction, webOnly: 'staff' }],
    'game.actions': [{ order: 210, component: Actions, webOnly: 'staff' }],
    'maker.game': [
      {
        order: -10,
        component: ({ game }) => game.slug && game.listed !== undefined && <Status game={game} />,
      },
    ],
    'editor.publish': [{ component: (h) => h.draft.listed !== undefined && <Panel {...h} /> }],
  },
});
