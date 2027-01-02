import { useEffect, useMemo, useRef, useState } from 'react';
import {
  can,
  DISLIKES,
  type Dislike,
  type GameDetail,
  hasAccount,
  isPublic,
  type Rating,
  type UsageReview,
} from 'zolvery/platform';
import type { MatchHost } from 'zolvery/runtime';
import { api, useSession } from '../app/api';
import { defineFeature, type GameSlot, type Slots } from '../app/features';
import { Chips, Detail, Icon, later, optionsOf, Tabs } from '../app/ui';
import { liveOf } from '../boards/live';
import { useFavorites } from '../favorites/use';
import { asking, closeAsking, keyFor, useRating, watchRating } from './mine';
import './usage.css';

const Totals = later(() => import('./Manage').then((m) => m.Totals), null);
const ForReview = later(() => import('./Manage').then((m) => m.ForReview), null);
const Review = later(() => import('./Manage').then((m) => m.Review), null);
const Popularity = later(() => import('./Popularity').then((m) => m.Popularity), null);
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

const REASONS = optionsOf(DISLIKES).map((o) => ({ id: o.value, label: o.label }));

/** Reasons on one line, which a mouse can page through. */
function ReasonRow({ rating, onRate }: { rating: Rating; onRate: (r: Rating) => void }) {
  const row = useRef<HTMLDivElement>(null);
  const page = () => {
    const el = row.current?.firstElementChild;
    if (!el) return;
    const end = el.scrollLeft + el.clientWidth >= el.scrollWidth - 2;
    el.scrollBy({ left: end ? -el.scrollWidth : el.clientWidth * 0.7, behavior: 'smooth' });
  };
  return (
    <>
      <div className="rate-reasons" ref={row}>
        <Tabs<Dislike | ''>
          chips
          scroll
          label="What went wrong?"
          tabs={REASONS}
          value={rating.reason ?? ''}
          onChange={(r) =>
            r && onRate(rating.reason === r ? { up: false } : { up: false, reason: r })
          }
        />
      </div>
      <button
        type="button"
        className="rate-close rate-more"
        aria-label="More reasons"
        title="More reasons"
        tabIndex={-1}
        onClick={page}
      >
        <Icon name="next" />
      </button>
    </>
  );
}

function Prompt({ game, host, who }: { game: GameDetail; host: MatchHost; who: string }) {
  const [asked] = useState(() => asking(host, who, game));
  const [shown, setShown] = useState(asked.shown);
  const box = useRef<HTMLElement>(null);
  const refocus = useRef(false);
  const mine = useRating(game, 'prompt');
  const known = useMemo(() => [game], [game]);
  const f = useFavorites(known);
  useEffect(() => {
    let live = true;
    asked.answer.then(() => live && setShown(asked.shown));
    return () => {
      live = false;
    };
  }, [asked]);
  const rating = mine?.rating ?? null;
  const step = !rating ? 'ask' : rating.up ? 'liked' : 'disliked';
  useEffect(() => {
    if (!refocus.current || step === 'ask') return;
    refocus.current = false;
    box.current?.querySelector<HTMLElement>('.rate-choices button, .rate-close')?.focus();
  }, [step]);
  if (!shown) return null;
  const give = (r: Rating) => mine?.give(r);
  const close = () => {
    closeAsking(host, game, !rating);
    setShown(false);
  };
  const loved = f.has(game.slug);
  const offering = rating?.up && isPublic(game) && f.ready;
  const said =
    mine?.error ??
    (!rating
      ? `Did you enjoy ${game.manifest.name.length > 22 ? 'this game' : game.manifest.name}?`
      : !rating.up && !rating.reason
        ? 'What went wrong?'
        : 'Thanks for rating');
  return (
    <section
      ref={box}
      className="rate"
      aria-label="Rate this game"
      data-replay="hide"
      onKeyDown={(e) => {
        if (e.key === 'Escape') close();
      }}
    >
      <div className="rate-line">
        {rating && !mine?.error && (
          <span className="rate-mark" aria-hidden="true">
            <Icon name={rating.up ? 'up' : 'dislike'} size={14} />
          </span>
        )}
        <p aria-live="polite" title={said}>
          {said}
        </p>
        <button
          type="button"
          className="rate-close"
          aria-label={rating ? 'Done rating' : 'Skip rating'}
          title={rating ? 'Done' : 'Not now'}
          onClick={close}
        >
          <Icon name="close" />
        </button>
      </div>
      <div className="rate-choices" key={step}>
        {!rating ? (
          [true, false].map((up) => (
            <button
              key={String(up)}
              type="button"
              className="rate-pick"
              onClick={(e) => {
                // Keep the keyboard's place when these buttons give way.
                refocus.current = e.detail === 0;
                give({ up });
              }}
            >
              <Icon name={up ? 'up' : 'dislike'} size={18} />
              {up ? 'Like' : 'Dislike'}
            </button>
          ))
        ) : !rating.up ? (
          <ReasonRow rating={rating} onRate={give} />
        ) : offering ? (
          <button
            type="button"
            className="rate-pick"
            aria-pressed={loved}
            onClick={() => f.set(game.slug, !loved)}
          >
            <Icon name="heart" size={18} filled={loved} />
            {loved ? 'In your favorites' : 'Add to favorites'}
          </button>
        ) : (
          <span className="rate-note">Your rating helps others find good games.</span>
        )}
      </div>
    </section>
  );
}

function AfterGame({ game, host }: Slots['game.result']) {
  const { actor } = useSession();
  const o = host.get();
  const live = liveOf(host);
  if (!hasAccount(actor) || !can(actor, 'game.rate', game) || live?.guest) return null;
  if (!o.result || o.result.forfeit !== undefined || !o.seats.some((s) => s.local)) return null;
  return <Prompt key={live?.id ?? keyFor(host)} game={game} host={host} who={actor.id!} />;
}

function Mine({ game }: GameSlot) {
  const mine = useRating(game);
  const [choosing, setChoosing] = useState(false);
  return (
    <>
      {game.liked !== undefined && <Detail label="Rating">{game.liked}% liked it</Detail>}
      {game.trending !== undefined && <Detail label="This week">Trending</Detail>}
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
  watch: (game, _, actor, seated) => watchRating(game, actor ?? seated?.actor),
  moderation: [
    {
      area: 'catalog',
      order: -10,
      component: Review,
      waiting: async () => (await api<UsageReview>('/usage/review')).held.length,
    },
    { area: 'catalog', order: 50, component: Popularity },
  ],
  slots: {
    'game.result': [{ order: 90, component: AfterGame }],
    'game.about': [{ order: 10, component: Mine }],
    'review.panel': [{ order: 10, component: ({ game }) => <ForReview id={game.slug} /> }],
    'stats.more': [{ component: Totals }],
    'profile.section': [{ order: 100, component: ExcludeAction, webOnly: 'staff' }],
  },
});
