import { WIDGET_CONTRACT } from 'zolvery/platform';
import { defineFeature } from '../app/features';
import { later } from '../app/ui';
import { chosenIn, widgetPath } from './choices';

const Widgets = later(() => import('./Widgets').then((m) => m.Widgets));
const Picker = later(() => import('./Picker').then((m) => m.Picker));

// The Android app shows the picker too. Only the widget itself stays on the website.
export default defineFeature({
  routes: [
    { path: '/widget', component: Widgets, keep: 'widget', webOnly: true },
    { path: '/widget/:slug', component: Widgets, keep: 'widget', webOnly: true },
    { path: WIDGET_CONTRACT.pickPath, component: Picker, reads: () => '/widgets' },
  ],
  alias(path) {
    const id = chosenIn(path);
    return id && widgetPath(id);
  },
});
