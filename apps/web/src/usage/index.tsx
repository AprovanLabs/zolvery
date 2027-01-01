import { useEffect, useState } from 'react';
import {
  can,
  DISLIKES,
  type GameDetail,
  hasAccount,
  type Rating,
  type RatingAsk,
  type UsageReview,
} from 'zolvery/platform';
import type { MatchHost } from 'zolvery/runtime';
import { api, useSession } from '../app/api';
import { defineFeature, type GameSlot, type Slots } from '../app/features';
import { Chips, Detail, Icon, later, optionsOf } from '../app/ui';
import { liveOf } from '../boards/live';
import { reported } from '../stats/watch';
import { loadRating, ratingPath, useRating } from './mine';
import './usage.css';

const Totals = later(() => import('./Manage').then((m) => m.Totals), null);
const ForReview = later(() => import('./Manage').then((m) => m.ForReview), null);
const Review = later(() => import('./Manage').then((m) => m.Review), null);
const Exclude = later(() => import('./Manage').then((m) => m.Exclude), null);

function Thumbs({ rating, onRate }: { rating: Rating | null; onRate: (r: Rating) => void }) {
  return (
    <span className="thumbs">
      {[true, false].map((up) => (
        <button
          key={String(up)}
          type="button"
          aria-pressed={rating?.up === up}
          aria-label={up ? 'Thumbs up' : 'Thumbs down'}
          title={up ? 'I liked it' : "I didn't like it"}
          onClick={() => rating?.up !== up && onRate({ up })}
        >
          <Icon name={up ? 'up' : 'dislike'} size={18} />
        </button>
      ))}
    </span>
  );
}

function Reasons({ rating, onRate }: { rating: Rating; onRate: (r: Rating) => void }) {
  return (
    <Chips
      label="What went wrong?"
      options={optionsOf(DISLIKES)}
      on={(r) => rating.reason === r}
      onToggle={(r) => onRate(rating.reason === r ? { up: false } : { up: false, reason: r })}
    />
  );
}

// One question per match, however often its result is drawn.
const asks = new WeakMap<MatchHost, Promise<boolean>>();
function ask(host: MatchHost, who: string, slug: string) {
  let a = asks.get(host);
  if (!a) {
    a = reported()
      .then(() => api<RatingAsk>(`${ratingPath(slug)}/ask`, {}))
      .then(
        async ({ ask }) => {
          await loadRating(who, slug).catch(() => {});
          return ask;
        },
        () => false,
      );
    asks.set(host, a);
  }
  return a;
}

function Prompt({ game, host, who }: { game: GameDetail; host: MatchHost; who: string }) {
  const [shown, setShown] = useState(false);
  const mine = useRating(game);
  useEffect(() => {
    let live = true;
    ask(host, who, game.slug).then((yes) => live && setShown(yes));
    return () => {
      live = false;
    };
  }, [host, who, game.slug]);
  if (!shown || !mine) return null;
  const { rating, error, give } = mine;
  const close = () => {
    asks.set(host, Promise.resolve(false));
    setShown(false);
    if (!rating) api(`${ratingPath(game.slug)}/dismiss`, {}).catch(() => {});
  };
  const choosing = rating && !rating.up;
  return (
    <section className="rate" aria-label="Rate this game">
      <div className="rate-line">
        <p aria-live="polite">
          {error ??
            (!rating
              ? `Did you enjoy ${game.manifest.name}?`
              : choosing && !rating.reason
                ? 'What went wrong?'
                : 'Thanks for rating')}
        </p>
        <Thumbs rating={rating} onRate={give} />
        <button
          type="button"
          className="rate-close"
          aria-label={rating ? 'Done rating' : 'Skip rating'}
          title={rating ? 'Done' : 'Skip'}
          onClick={close}
        >
          <Icon name="close" />
        </button>
      </div>
      {choosing && rating && <Reasons rating={rating} onRate={give} />}
    </section>
  );
}

function AfterGame({ game, host }: Slots['game.result']) {
  const { actor } = useSession();
  const o = host.get();
  if (!hasAccount(actor) || !can(actor, 'game.rate', game)) return null;
  if (!o.result || o.result.forfeit !== undefined || !o.seats.some((s) => s.local)) return null;
  return <Prompt key={liveOf(host)?.id} game={game} host={host} who={actor.id!} />;
}

function Mine({ game }: GameSlot) {
  const mine = useRating(game);
  const [choosing, setChoosing] = useState(false);
  return (
    <>
      {game.liked !== undefined && <Detail label="Rating">{game.liked}% liked it</Detail>}
      {mine?.can && (
        <>
          <Detail label="Your rating">
            <Thumbs
              rating={mine.rating}
              onRate={(r) => {
                setChoosing(!r.up);
                mine.give(r);
              }}
            />
          </Detail>
          {choosing && mine.rating && !mine.rating.up && (
            <Reasons
              rating={mine.rating}
              onRate={(r) => {
                setChoosing(false);
                mine.give(r);
              }}
            />
          )}
          {mine.error && <p className="hint">{mine.error}</p>}
        </>
      )}
    </>
  );
}

function ExcludeAction({ profile }: Slots['profile.section']) {
  const { actor } = useSession();
  return can(actor, 'moderate') && profile.id !== actor.id && !profile.guest ? (
    <Exclude id={profile.id} />
  ) : null;
}

export default defineFeature({
  moderation: [
    {
      area: 'catalog',
      order: -10,
      component: Review,
      waiting: async () => (await api<UsageReview>('/usage/review')).held.length,
    },
  ],
  slots: {
    'game.result': [{ order: 90, component: AfterGame }],
    'game.about': [{ order: 10, component: Mine }],
    'review.panel': [{ order: 10, component: ({ game }) => <ForReview id={game.slug} /> }],
    'stats.more': [{ component: Totals }],
    'profile.section': [{ order: 100, component: ExcludeAction, webOnly: 'staff' }],
  },
});
