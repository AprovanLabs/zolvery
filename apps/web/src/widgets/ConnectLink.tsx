// Where pairing widgets with the Android app enters the site.
import { can, WIDGET_PAIRING, type WidgetPairing } from 'zolvery/platform';
import { api, useLoad, useSession } from '../app/api';
import type { Feature } from '../app/features';
import { PAIRS } from '../app/shell';
import { later, RowLink } from '../app/ui';
import { PAIRING } from './pairing';

/** The way to connect widgets while only some players may, since the picker can't tell who. */
function AccountLink() {
  const { actor } = useSession();
  const offer = useLoad(`${PAIRING}:${actor.id}`, () =>
    can(actor, 'account.widget') ? api<WidgetPairing>(PAIRING) : Promise.resolve(null),
  );
  return offer.status === 'ready' && offer.data?.open ? (
    <RowLink to={WIDGET_PAIRING.page}>Connect your widget</RowLink>
  ) : null;
}

export const CONNECT = {
  path: WIDGET_PAIRING.page,
  component: later(() => import('./Connect').then((m) => m.Connect)),
};
export const CONNECT_SLOTS: Feature['slots'] = PAIRS
  ? { 'account.links': [{ order: 0, component: AccountLink }] }
  : {};
