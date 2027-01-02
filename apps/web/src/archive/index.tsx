import { type Archive, hasArchive } from 'zolvery/platform';
import { addDays, isDay } from 'zolvery/runtime';
import { api } from '../app/api';
import { defineFeature } from '../app/features';
import { later } from '../app/ui';
import {
  ARCHIVE,
  archiveApi,
  archivePage,
  dateOf,
  dayName,
  monthName,
  monthShort,
  pageApi,
  replayPath,
  shortDay,
  toPage,
  weekday,
} from './model';
import { seriesParts } from './series';

const calendar = seriesParts({
  id: ARCHIVE,
  label: 'Replay',
  exists: (game) => !game.hidden && hasArchive(game.manifest),
  page: archivePage,
  play: replayPath,
  param: 'day',
  unlock: 'archive.full',
  valid: isDay,
  api: (slug, day) => `${archiveApi(slug)}/${day}`,
  load: async (slug, limit, before) => toPage(await api<Archive>(pageApi(slug, limit, before))),
  from: (day) => addDays(day, 1),
  tile: (day) => (
    <span className="archive-date" aria-hidden="true">
      <small>{monthShort(day)}</small>
      <b>{dateOf(day)}</b>
    </span>
  ),
  name: (day, today, grouped) =>
    grouped ? (
      <>
        {weekday(day)}
        <span className="sr-only">, {shortDay(day)}</span>
      </>
    ) : (
      dayName(day, today)
    ),
  short: shortDay,
  group: monthName,
  words: {
    title: 'Past days',
    about: "Play earlier games as often as you like. Replays don't count on leaderboards.",
    more: 'More past days',
    next: 'Show earlier days',
    empty: ['No past days yet', "Each day's game appears here once it has ended."],
    none: ['No past days', "This game doesn't keep earlier days to play."],
    missing: ['Nothing to play for that day', 'Pick another day from the list.'],
    locked: ['That day is locked', 'Pick a more recent day.'],
    offer: 'Play every past day',
    terms: 'Accept the terms once to play past days.',
    waiting: 'Unfinished replay',
    resume: (day) => `Game from ${day}`,
    banner: (day) => `Replay of ${day}`,
    finished: 'Replayed',
  },
});

const Backfill = later(() => import('./Backfill').then((m) => m.Backfill));
const ModerateBackfill = later(() => import('./Backfill').then((m) => m.ModerateBackfill), null);

export default defineFeature({
  moderation: [{ area: 'puzzles', order: 20, component: ModerateBackfill }],
  routes: [{ path: '/archive/:slug', component: calendar.SeriesList }],
  slots: {
    'setup.waiting': [{ component: calendar.Resume, order: 10 }],
    'setup.more': [{ component: calendar.More }],
    'game.banner': [{ component: calendar.Banner }],
    'content.more': [{ component: Backfill }],
  },
  sources: [calendar.source],
});
