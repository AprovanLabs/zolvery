import type { ReactNode } from 'react';
import { billingOn, hasAccount } from 'zolvery/platform';
import { useSession } from '../app/api';
import { defineFeature, type EditorHandle } from '../app/features';
import { later } from '../app/ui';

import { assistStatus, mayAsk } from './status';

const Assist = later(() => import('./Assist').then((m) => m.Assist));
const Start = later(() => import('./Start').then((m) => m.Start), null);
const Offer = later(() => import('./Start').then((m) => m.Offer));
const Budget = later(() => import('./Budget').then((m) => m.Budget), null);

function Gate(props: EditorHandle) {
  const { actor } = useSession();
  return props.draft.local || !mayAsk(actor) ? null : <Assist {...props} />;
}

function StartGate() {
  const { actor } = useSession();
  return mayAsk(actor) ? <Start /> : null;
}

function Locked({ otherwise }: { otherwise: ReactNode }) {
  const { actor } = useSession();
  return hasAccount(actor) && billingOn(actor) ? <Offer otherwise={otherwise} /> : otherwise;
}

export default defineFeature({
  webOnly: true,
  moderation: [{ area: 'settings', component: Budget }],
  assists: async (actor) => mayAsk(actor) && (await assistStatus(actor)).enabled,
  locked: Locked,
  slots: {
    'maker.start': [{ component: StartGate }],
    'editor.assist': [{ component: Gate }],
  },
});
