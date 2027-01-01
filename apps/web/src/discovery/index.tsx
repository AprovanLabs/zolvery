import { useState } from 'react';
import { can, isLength, isPublic, LENGTHS, type Proposal } from 'zolvery/platform';
import { api, useSession } from '../app/api';
import { defineFeature, type GameSlot, type Slots } from '../app/features';
import { BarButton, ChipLinks, Detail, Dialog, later } from '../app/ui';
import { SETUP } from '../play/model';
import { NextGame, SimilarGames, TagLinks, useRelated } from './related';
import './discovery.css';

const Mine = later(() => import('./Manage').then((m) => m.Mine), null);
const Curate = later(() => import('./Manage').then((m) => m.Curate));
const Review = later(() => import('./Manage').then((m) => m.Review), null);
const Proposals = later(() => import('./Manage').then((m) => m.Proposals), null);

function Facts({ game }: GameSlot) {
  const { links } = useRelated(game, { most: 0 });
  const m = game.meta;
  if (!m) return null;
  return (
    <>
      {isLength(m.length) && <Detail label="Play time">{LENGTHS[m.length]}</Detail>}
      {links.length > 0 && (
        <div className="about-tags">
          <ChipLinks label="More like this" links={links} />
        </div>
      )}
    </>
  );
}

function CurateAction({ game }: GameSlot) {
  const { actor } = useSession();
  const [open, setOpen] = useState(false);
  if (!can(actor, 'moderate') || !isPublic(game)) return null;
  return (
    <>
      <BarButton icon="filter" label="Catalog listing" onClick={() => setOpen(true)} />
      {open && (
        <Dialog title="Catalog listing" onClose={() => setOpen(false)}>
          <Curate id={game.slug} done={() => setOpen(false)} />
        </Dialog>
      )}
    </>
  );
}

export default defineFeature({
  moderation: [
    {
      area: 'reviews',
      order: 10,
      component: Proposals,
      waiting: async () => (await api<Proposal[]>('/discovery/proposals')).length,
    },
  ],
  slots: {
    'setup.tags': [
      { component: (p) => isPublic(p.game) && p.game.meta && <TagLinks game={p.game} /> },
    ],
    'setup.more': [
      { order: 100, component: ({ game }) => isPublic(game) && <SimilarGames game={game} /> },
    ],
    'game.next': [{ component: ({ game }) => isPublic(game) && <NextGame game={game} /> }],
    'game.more': [
      {
        component: ({ game, mode }) =>
          mode !== SETUP && isPublic(game) && <SimilarGames game={game} size={36} />,
      },
    ],
    'game.about': [
      { order: 5, component: (p) => isPublic(p.game) && p.game.meta && <Facts {...p} /> },
    ],
    'game.actions': [{ order: 150, component: CurateAction, webOnly: true }],
    'editor.panel': [
      {
        order: -10,
        component: ({ draft }) => !draft.local && <Mine key={draft.id} draft={draft} />,
      },
    ],
    'review.submit': [{ component: ({ draft }) => <Mine key={draft.id} draft={draft} /> }],
    'review.panel': [{ component: (p: Slots['review.panel']) => p.listing && <Review {...p} /> }],
  },
});
