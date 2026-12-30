import { type Entitlement, needsPlan } from 'zolvery/platform';
import { useSession } from '../app/api';
import { defineFeature, type Slots } from '../app/features';

const NOTES: Record<Entitlement, string> = {
  'archive.full': 'Earlier days come with Zolvery Pro.',
  'table.private': 'Private tables come with Zolvery Pro.',
};

function Upgrade({ action, note }: Slots['upgrade']) {
  const { actor } = useSession();
  if (!needsPlan(actor, action)) return null;
  return <span className="upgrade">{note ?? NOTES[action]}</span>;
}

export default defineFeature({ slots: { upgrade: [{ component: Upgrade }] } });
