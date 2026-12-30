import { defineFeature } from '../app/features';
import { later } from '../app/ui';

const Generated = later(() => import('./Generated').then((m) => m.Generated), null);

export default defineFeature({
  slots: { 'moderation.section': [{ order: 10, component: Generated }] },
});
