import { WIDGET_CONTRACT, WIDGET_LEVEL_HEADER, WIDGET_STAGE_LEVEL } from 'zolvery/platform';
import { markRequests } from '../app/api';
import { defineFeature } from '../app/features';
import { PLATFORM } from '../app/shell';
import { later } from '../app/ui';
import { CONNECT, CONNECT_SLOTS } from './ConnectLink';
import { chosenIn, widgetPath } from './choices';

const Widgets = later(() => import('./Widgets').then((m) => m.Widgets));
const Picker = later(() => import('./Picker').then((m) => m.Picker));

// In a browser the widget shows the player's own matches. Apps' own widgets choose for themselves.
if (!PLATFORM) markRequests('/widgets', { [WIDGET_LEVEL_HEADER]: String(WIDGET_STAGE_LEVEL) });

// The Android app shows the picker too. Only the widget itself stays on the website.
export default defineFeature({
  routes: [
    { path: '/widget', component: Widgets, keep: 'widget', webOnly: true },
    { path: '/widget/:slug', component: Widgets, keep: 'widget', webOnly: true },
    { path: WIDGET_CONTRACT.pickPath, component: Picker, reads: () => '/widgets' },
    CONNECT,
  ],
  slots: {
    ...CONNECT_SLOTS,
    'preview.mini': [{ component: later(() => import('./Widgets').then((m) => m.Trial)) }],
  },
  alias(path) {
    const id = chosenIn(path);
    return id && widgetPath(id);
  },
});
