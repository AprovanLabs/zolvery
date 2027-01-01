import { APP_PAGES, readTableLink, tablePath } from 'zolvery/platform';
import { defineFeature } from '../app/features';
import { InviteNotice } from './invites';
import { GameTables, HomeTables, online, TablesPage } from './parts';
import { ChatStart } from './start';
import { TablePage } from './TablePage';
import './table.css';

export default defineFeature({
  routes: [
    { path: '/table/:id', component: TablePage },
    { path: APP_PAGES.turns, component: TablesPage },
    { path: '/chat/:slug', component: ChatStart },
  ],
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
