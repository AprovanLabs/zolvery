// Private games, invitations to them, and review before they are listed.
import { type ComponentType, useState } from 'react';
import { can, offered } from 'zolvery/platform';
import { useLoad, useSession } from '../app/api';
import { defineFeature, type GameSlot, type Slots } from '../app/features';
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
import { players, playPath } from '../play/model';
import { reviews, sharedGames } from './data';
import { STATUS, subject } from './model';
import './review.css';

const quietLater = <P extends object>(load: () => Promise<ComponentType<P>>) => later(load, null);

const Invites = later(() => import('./share').then((m) => m.Invites));
const TableLink = quietLater(() => import('./share').then((m) => m.TableLink));
const Leave = quietLater(() => import('./share').then((m) => m.Leave));
const Delist = quietLater(() => import('./Decide').then((m) => m.DelistDialog));
const Queue = quietLater(() => import('./Decide').then((m) => m.Queue));
const Panel = later(() => import('./Panel').then((m) => m.Panel));

function Shared({ who }: { who: string }) {
  const list = useLoad(who, () => sharedGames.get(who));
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
            detail={`${g.ownerId === who ? 'Your game' : `By ${g.author}`} · ${players(g.manifest)}`}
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
    <Dialog title={`Invite to ${game.manifest.name}`} onClose={onClose}>
      <Invites slug={game.slug} name={game.manifest.name} />
    </Dialog>
  );
}

function PrivateNotice({ game }: Slots['game.notice']) {
  const { actor } = useSession();
  const [open, setOpen] = useState(false);
  if (!game.private) return null;
  const mine = offered(actor, 'game.invite', game);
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
      <BarButton icon="people" label="Invite" onClick={() => setOpen(true)} />
      {open && <InviteDialog game={game} onClose={() => setOpen(false)} />}
    </>
  );
}

function Actions({ game }: GameSlot) {
  const { actor } = useSession();
  const [open, setOpen] = useState(false);
  if (game.invited) return <Leave game={game} />;
  if (game.private || !game.ownerId || !can(actor, 'moderate')) return null;
  return (
    <>
      <BarButton icon="lock" label="Delist" onClick={() => setOpen(true)} />
      {open && (
        <Delist
          slug={game.slug}
          name={game.manifest.name}
          onClose={() => setOpen(false)}
          done={() => location.reload()}
        />
      )}
    </>
  );
}

function Status({ game }: Slots['maker.game']) {
  const { actor } = useSession();
  const all = useLoad(actor.id ?? '', () => reviews.get(actor.id ?? ''));
  const s = all.status === 'ready' ? all.data[game.id] : undefined;
  if (!s || (s.status === 'approved' && (!game.listed || s.kind === 'content'))) return null;
  return (
    <small className="rv-status" data-status={s.status}>
      {s.status === 'delisted' ? STATUS.delisted : `${subject(s)}: ${STATUS[s.status]}`}
    </small>
  );
}

export default defineFeature({
  routes: [
    { path: '/join/:token', component: later(() => import('./share').then((m) => m.JoinPage)) },
    { path: '/review', component: later(() => import('./Decide').then((m) => m.QueuePage)) },
    {
      path: '/review/submit/:id',
      component: later(() => import('./Submit').then((m) => m.SubmitPage)),
    },
    { path: '/review/:id', component: later(() => import('./Review').then((m) => m.ReviewPage)) },
  ],
  unlisted: (who) => sharedGames.get(who),
  slots: {
    'home.sections': [{ order: -5, component: SharedGames }],
    'game.notice': [{ component: PrivateNotice }],
    'game.share': [{ component: Share }],
    'game.actions': [{ order: 210, component: Actions }],
    'maker.game': [
      {
        order: -10,
        component: ({ game }) => game.slug && game.listed !== undefined && <Status game={game} />,
      },
    ],
    'editor.publish': [
      { component: (h) => h.draft.listed !== undefined && !h.draft.local && <Panel {...h} /> },
    ],
    'moderation.queue': [{ component: Queue }],
  },
});
