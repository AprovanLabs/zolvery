import { useState } from 'react';
import type { StatsSummary } from 'zolvery/platform';
import { api, shared, useLoad, useSession } from '../app/api';
import { defineFeature, type EditorHandle, type Slots } from '../app/features';
import { BarButton, Dialog, later } from '../app/ui';
import { line } from './format';
import { watchGame } from './watch';

const totals = shared(() =>
  api<Record<string, StatsSummary>>('/stats').catch(() => ({}) as Record<string, StatsSummary>),
);
const Stats = later(() => import('./Stats').then((m) => m.Stats));

function Summary({ id }: { id: string }) {
  const { actor } = useSession();
  const all = useLoad(actor.id ?? '', () => totals.get(actor.id ?? ''));
  const s = all.status === 'ready' ? all.data[id] : undefined;
  return s ? <small>{line(s)}</small> : null;
}

function Open({ game }: Slots['maker.actions']) {
  const [open, setOpen] = useState(false);
  if (!game.slug) return null;
  return (
    <>
      <BarButton
        icon="chart"
        label={`Stats for ${game.name}`}
        compact
        onClick={() => setOpen(true)}
      />
      {open && (
        <Dialog title={`${game.name} stats`} onClose={() => setOpen(false)}>
          <Stats id={game.id} />
        </Dialog>
      )}
    </>
  );
}

export default defineFeature({
  watch: (game, mode, actor) => {
    totals.forget();
    return watchGame(game, mode, undefined, actor);
  },
  slots: {
    'maker.game': [{ component: ({ game }) => game.slug && <Summary id={game.id} /> }],
    'maker.actions': [{ component: Open }],
    'editor.panel': [
      {
        component: ({ draft }: EditorHandle) =>
          draft.slug && !draft.local && <Stats id={draft.id} panel />,
      },
    ],
  },
});
