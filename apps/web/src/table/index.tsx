import { defineFeature } from '../app/features';
import { InviteNotice } from './invites';
import { HomeTables, online } from './parts';
import { TablePage } from './TablePage';
import './table.css';

export default defineFeature({
  routes: [{ path: '/table/:id', component: TablePage }],
  slots: {
    'home.sections': [{ component: HomeTables, order: -10 }],
    'app.overlay': [{ component: InviteNotice }],
  },
  sources: [online],
});
