import { defineFeature } from '../app/features';
import { later } from '../app/ui';

const Widgets = later(() => import('./Widgets').then((m) => m.Widgets));

export default defineFeature({
  webOnly: true,
  routes: [
    { path: '/widget', component: Widgets, keep: 'widget' },
    { path: '/widget/:slug', component: Widgets, keep: 'widget' },
  ],
});
