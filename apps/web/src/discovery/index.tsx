import { useState } from 'react';
import {
  CATEGORIES,
  can,
  type GameDetail,
  isCategory,
  isLength,
  isPublic,
  LENGTHS,
  type Proposal,
} from 'zolvery/platform';
import { api, useSession } from '../app/api';
import { defineFeature, type GameSlot, type Slots } from '../app/features';
import { Link } from '../app/router';
import { BarButton, Detail, Dialog, later, Section } from '../app/ui';
import { useFavorites } from '../favorites/use';
import { browsePath, byline } from '../home/shelves';
import { SETUP } from '../play/model';
import { roots, similar } from './model';
import { GameRows } from './rows';
import { useCatalog, useTaste } from './taste';
import './discovery.css';

const Mine = later(() => import('./Manage').then((m) => m.Mine), null);
const Curate = later(() => import('./Manage').then((m) => m.Curate));
const Review = later(() => import('./Manage').then((m) => m.Review), null);
const Proposals = later(() => import('./Manage').then((m) => m.Proposals), null);

const MOST = 3;

function Related({ game, size }: { game: GameDetail; size?: number }) {
  const games = useCatalog().filter(isPublic);
  const taste = useTaste();
  const family = roots(games);
  const remixes = games.filter((g) => family.get(g.slug) === game.slug);
  // Favorites are already close at hand.
  const loved = useFavorites();
  const like = similar(game, games, (g) => taste.skip(g) || loved.has(g.slug), MOST);
  return (
    <>
      {remixes.length > 0 && (
        <Section
          title="Remixes"
          aside={
            remixes.length > MOST && (
              <Link className="text-link" to={browsePath({ remixes: game.slug })}>
                All {remixes.length} remixes
              </Link>
            )
          }
        >
          <GameRows games={remixes.slice(0, MOST)} size={size} />
        </Section>
      )}
      {like.length > 0 && (
        <Section title="Similar games">
          <GameRows
            games={like}
            size={size}
            detail={
              size
                ? (g) => (isLength(g.meta?.length) ? LENGTHS[g.meta.length] : byline(g))
                : undefined
            }
          />
        </Section>
      )}
    </>
  );
}

function Facts({ game }: GameSlot) {
  const m = game.meta;
  if (!m || !isPublic(game)) return null;
  return (
    <>
      {isCategory(m.category) && (
        <Detail label="Category">
          <Link className="text-link" to={browsePath({ category: m.category })}>
            {CATEGORIES[m.category]}
          </Link>
        </Detail>
      )}
      {isLength(m.length) && <Detail label="Play time">{LENGTHS[m.length]}</Detail>}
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
    'setup.more': [
      { order: 100, component: ({ game }) => isPublic(game) && <Related game={game} /> },
    ],
    'game.more': [
      {
        component: ({ game, mode }) =>
          mode !== SETUP && isPublic(game) && <Related game={game} size={36} />,
      },
    ],
    'game.about': [{ order: 5, component: Facts }],
    'game.actions': [{ order: 150, component: CurateAction }],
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
