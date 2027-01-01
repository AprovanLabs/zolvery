// Loaded with the app, so everything heavy stays behind a lazy import.
import { can } from 'zolvery/platform';
import { defineFeature } from '../app/features';
import { later } from '../app/ui';
import { RemixActions, RemixCredit } from './Remix';

export default defineFeature({
  webOnly: true,
  routes: [
    { path: '/make', component: later(() => import('./Games').then((m) => m.GamesPage)) },
    { path: '/make/:id', component: later(() => import('./Editor').then((m) => m.default)) },
  ],
  // Where command line tokens used to be managed.
  alias: (path) => (path === '/make/tokens' ? '/make' : null),
  nav: [
    {
      to: '/make',
      label: 'My games',
      icon: 'edit',
      order: 50,
      show: (actor) => can(actor, 'draft.create'),
    },
  ],
  slots: {
    'game.actions': [{ order: 50, component: RemixActions }],
    'game.about': [{ order: 50, component: RemixCredit }],
  },
});
