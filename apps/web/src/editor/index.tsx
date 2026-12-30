// Loaded with the app, so everything heavy stays behind a lazy import.
import { can } from 'zolvery/platform';
import { defineFeature } from '../app/features';
import { later } from '../app/ui';
import { RemixActions, RemixCredit } from './Remix';
import './remix.css';

export default defineFeature({
  routes: [
    { path: '/make', component: later(() => import('./Games').then((m) => m.GamesPage)) },
    { path: '/make/tokens', component: later(() => import('./Games').then((m) => m.TokensPage)) },
    { path: '/make/:id', component: later(() => import('./Editor').then((m) => m.default)) },
  ],
  nav: [
    {
      to: '/make',
      label: 'My games',
      icon: 'code',
      order: 50,
      show: (actor) => can(actor, 'game.create'),
    },
  ],
  slots: {
    'game.actions': [{ order: 50, component: RemixActions }],
    'game.panel': [{ order: 50, component: RemixCredit }],
  },
});
