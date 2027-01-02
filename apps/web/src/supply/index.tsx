import type { SupplyStatus } from 'zolvery/platform';
import { api } from '../app/api';
import { defineFeature } from '../app/features';
import { later } from '../app/ui';

const Overview = later(() => import('./Supply').then((m) => m.Overview));
const Import = later(() => import('./Supply').then((m) => m.Import), null);
const Review = later(() => import('./Supply').then((m) => m.Review));

export default defineFeature({
  webOnly: true,
  routes: [{ path: '/moderation/puzzles/:slug', component: Review, webOnly: 'staff' }],
  moderation: [
    {
      area: 'puzzles',
      component: Overview,
      waiting: async () =>
        (await api<SupplyStatus>('/supply')).games.reduce((n, g) => n + g.waiting, 0),
    },
    { area: 'puzzles', order: 30, component: Import },
  ],
});
