import { readTableLink, tablePath } from 'zolvery/platform';
import { defineFeature } from '../app/features';
import { InviteNotice } from './invites';
import { GameTables, HomeTables, online } from './parts';
import { TablePage } from './TablePage';
import './table.css';

export default defineFeature({
  routes: [{ path: '/table/:id', component: TablePage }],
  alias(path) {
    const link = readTableLink(path);
    return link?.short ? tablePath(link.id) : null;
  },
  slots: {
    'home.sections': [{ component: HomeTables, order: -10 }],
    'setup.waiting': [{ component: GameTables }],
    'app.overlay': [{ component: InviteNotice }],
  },
  sources: [online],
});
