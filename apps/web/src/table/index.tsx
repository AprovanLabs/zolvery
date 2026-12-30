import { defineFeature } from '../app/features';
import { HomeTables, online } from './parts';
import { TablePage } from './TablePage';
import './table.css';

export default defineFeature({
  routes: [{ path: '/table/:id', component: TablePage }],
  slots: { 'home.sections': [{ component: HomeTables, order: -10 }] },
  sources: [online],
});
