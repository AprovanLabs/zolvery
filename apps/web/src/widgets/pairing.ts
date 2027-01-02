// Connecting the widgets of an app that runs in the browser and can't read the session.
import {
  isWidgetEntry,
  WIDGET_PAIRING as P,
  type WidgetListing,
  type WidgetPairing,
} from 'zolvery/platform';
import { appIntent } from '../app/shell';
import { readable } from './choices';

export const PAIRING = P.approvePath.slice('/api'.length);

/** An address only the Android app answers. */
export const toApp = (step: 'start' | 'paired' | 'cancel', q: Record<string, string> = {}) =>
  appIntent(P.callback, step, q);

/** `list` led by the entry that connects a widget, unless the list has entries already. */
export function inviting(list: WidgetListing[], offer: WidgetPairing | null): WidgetListing[] {
  if (!offer?.entry || list.some((g) => isWidgetEntry(g.slug))) return list;
  return readable([offer.entry, ...list.map((g) => ({ ...g, section: g.section ?? offer.rest }))]);
}
