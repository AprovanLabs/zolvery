import { useEffect, useMemo } from 'react';
import { browsePath } from 'zolvery/browse';
import { isPublic } from 'zolvery/platform';
import { useSession } from '../app/api';
import { refusedFor } from '../app/entitlements';
import { defineFeature, type Slots } from '../app/features';
import { host } from '../app/host';
import { useRenew } from '../app/renew';
import { usePath } from '../app/router';
import { BarButton, RowButton, RowLink, Toast } from '../app/ui';
import { favorites, keeper, useFavorites } from './use';

const hint = (on: boolean) => (on ? 'Remove from favorites' : 'Add to favorites');

function InTools({ game }: Slots['game.tools']) {
  const known = useMemo(() => [game], [game]);
  const f = useFavorites(known);
  if (!isPublic(game)) return null;
  // A chat's list of games knows only the favorites an account keeps.
  if (host.talk && !f.who) return null;
  const on = f.has(game.slug);
  return (
    <BarButton
      icon="heart"
      data-replay="hide"
      label="Favorite"
      title={hint(on)}
      filled={on}
      aria-pressed={on}
      onClick={() => f.set(game.slug, !on)}
    />
  );
}

function InRow({ game }: Slots['home.actions']) {
  const f = useFavorites();
  if (!isPublic(game)) return null;
  const on = f.has(game.slug);
  return (
    <RowButton
      icon="heart"
      data-replay="hide"
      label={`Favorite ${game.manifest.name}`}
      hint={hint(on)}
      filled={on}
      aria-pressed={on}
      onClick={() => f.set(game.slug, !on)}
    />
  );
}

/** Keeps favorites current on every page and says when a change failed. */
function Sync() {
  const { actor, offline } = useSession();
  const who = keeper(actor);
  const path = usePath();
  const { problem } = useFavorites();
  // Changes made on other devices arrive on coming back or moving on.
  useEffect(() => {
    if (!who || offline) return;
    if (favorites.get().who === who && favorites.get().ready) void favorites.load();
  }, [who, offline, path]);
  useEffect(() => {
    if (!who || offline) return;
    const back = () => void favorites.load();
    addEventListener('focus', back);
    return () => removeEventListener('focus', back);
  }, [who, offline]);
  useRenew(() => (who ? favorites.load() : favorites.reread()), !offline);
  useEffect(() => {
    if (!problem) return;
    const t = setTimeout(favorites.dismiss, refusedFor(problem) ? 12_000 : 6000);
    return () => clearTimeout(t);
  }, [problem]);
  return (
    problem && (
      <Toast alert onClose={favorites.dismiss}>
        {problem}
      </Toast>
    )
  );
}

export default defineFeature({
  slots: {
    'app.overlay': [{ component: () => (usePath().startsWith('/embed/') ? null : <Sync />) }],
    'game.tools': [{ component: InTools }],
    'home.actions': [{ component: InRow }],
    'account.links': [
      {
        order: -10,
        component: () => <RowLink to={browsePath({ favorites: true })}>Favorites</RowLink>,
      },
    ],
  },
});
