import type { GenerateStatus } from 'zolvery/platform';
import { api } from '../app/api';
import { defineFeature } from '../app/features';
import { later } from '../app/ui';

const Generated = later(() => import('./Generated').then((m) => m.Generated), null);

const Requests = later(() => import('./Requests').then((m) => m.Requests), null);

const GeneratedDays = later(() => import('./Generated').then((m) => m.GeneratedDays));

export default defineFeature({
  webOnly: true,
  moderation: [
    { area: 'puzzles', order: 8, component: Requests },
    {
      area: 'puzzles',
      order: 10,
      component: Generated,
      waiting: async () =>
        (await api<GenerateStatus>('/generate')).games.reduce(
          (n, g) => n + g.days.filter((d) => d.status === 'held').length,
          0,
        ),
    },
  ],
  slots: {
    'content.batch': [{ component: GeneratedDays, webOnly: 'staff' }],
  },
});
