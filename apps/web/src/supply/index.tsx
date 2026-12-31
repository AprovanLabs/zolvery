import { defineFeature } from '../app/features';
import { later } from '../app/ui';

const Overview = later(() => import('./Supply').then((m) => m.Overview));
const Review = later(() => import('./Supply').then((m) => m.Review));
const Summary = later(() => import('./Supply').then((m) => m.Summary), null);

export default defineFeature({
  routes: [
    { path: '/moderation/puzzles', component: Overview },
    { path: '/moderation/puzzles/:slug', component: Review },
  ],
  slots: { 'moderation.queue': [{ order: 10, component: Summary }] },
});
