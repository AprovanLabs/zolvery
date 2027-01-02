import type { ScreeningQueue } from 'zolvery/platform';
import { api } from '../app/api';
import { defineFeature } from '../app/features';
import { later } from '../app/later';

export default defineFeature({
  moderation: [
    {
      area: 'entries',
      order: -10,
      component: later(() => import('./Queue').then((m) => m.Queue)),
      waiting: async () => (await api<ScreeningQueue>('/screening')).total,
    },
    {
      area: 'settings',
      order: 25,
      component: later(() => import('./Budget').then((m) => m.Budget)),
    },
  ],
});
