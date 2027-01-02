import { billingOn, type GenerateStatus } from 'zolvery/platform';
import { cadenceOf } from 'zolvery/runtime';
import { api, useSession } from '../app/api';
import { defineFeature, type Slots } from '../app/features';
import { later } from '../app/ui';

const Generated = later(() => import('./Generated').then((m) => m.Generated), null);

const Requests = later(() => import('./Requests').then((m) => m.Requests), null);

const GeneratedDays = later(() => import('./Generated').then((m) => m.GeneratedDays));

const Maker = later(() => import('./Maker').then((m) => m.Maker), null);

/** Puzzles a maker pays for with AI credits. */
function ForMaker(props: Slots['content.add']) {
  const { actor } = useSession();
  const { ownerId, manifest } = props.game;
  const open =
    ownerId !== null &&
    ownerId === actor.id &&
    billingOn(actor, 'ai.credits') &&
    !manifest.realtime &&
    cadenceOf(manifest) === 'day';
  return open ? <Maker {...props} /> : null;
}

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
    'content.add': [{ component: ForMaker }],
    'content.batch': [{ component: GeneratedDays, webOnly: 'staff' }],
  },
});
