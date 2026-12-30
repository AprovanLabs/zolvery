import { defineFeature } from '../app/features';
import { later } from '../app/ui';

const Generated = later(() => import('./Generated').then((m) => m.Generated), null);

const GeneratedDays = later(() => import('./Generated').then((m) => m.GeneratedDays));

export default defineFeature({
  slots: {
    'moderation.section': [{ order: 10, component: Generated }],
    'content.batch': [{ component: GeneratedDays }],
  },
});
