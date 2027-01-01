// Unsent drafts of live matches, kept on this device so a reload doesn't lose them.
import type { DraftStore } from 'zolvery/runtime';
import { forget, recall, remember } from './memory';

/** Most matches whose drafts are kept. */
const KEPT = 8;

const keyOf = (id: string) => `drafts.${id}`;
const index = () => {
  const all = recall<unknown>('drafts');
  return Array.isArray(all) ? all.filter((s): s is string => typeof s === 'string') : [];
};

export const drafts: DraftStore = {
  read: (id) => recall(keyOf(id)),
  write(id, list) {
    const was = index();
    const rest = was.filter((s) => s !== id);
    if (!list.length) {
      forget(keyOf(id));
      if (rest.length !== was.length) remember('drafts', rest);
      return;
    }
    remember(keyOf(id), list);
    if (was[0] === id) return;
    const all = [id, ...rest];
    for (const old of all.slice(KEPT)) forget(keyOf(old));
    remember('drafts', all.slice(0, KEPT));
  },
};
