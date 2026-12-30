// Loaded with the app, so everything heavy stays behind a lazy import.
import { type ComponentType, lazy, Suspense } from 'react';
import { can } from 'zolvery/platform';
import { defineFeature } from '../app/features';
import type { Params } from '../app/router';
import { Spinner } from '../app/ui';
import { RemixActions, RemixCredit } from './Remix';
import './remix.css';

type Props = { params: Params };

function later(load: () => Promise<ComponentType<Props>>) {
  const C = lazy(() => load().then((c) => ({ default: c })));
  return (props: Props) => (
    <Suspense fallback={<Spinner />}>
      <C {...props} />
    </Suspense>
  );
}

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
