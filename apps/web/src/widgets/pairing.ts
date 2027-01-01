// Connecting the widgets of an app that runs in the browser and can't read the session.
import {
  ANDROID_PACKAGE,
  isWidgetEntry,
  WIDGET_PAIRING as P,
  type WidgetListing,
  type WidgetPairing,
} from 'zolvery/platform';
import { readable } from './choices';

export const PAIRING = P.approvePath.slice('/api'.length);

/** An address only the Android app answers. */
export function toApp(step: 'start' | 'paired' | 'cancel', q: Record<string, string> = {}) {
  const [scheme, at] = P.callback.split('://');
  const query = new URLSearchParams(q).toString();
  return `intent://${at}/${step}${query ? `?${query}` : ''}#Intent;scheme=${scheme};package=${ANDROID_PACKAGE};end`;
}

/** `list` led by the entry that connects a widget, unless the list has entries already. */
export function inviting(list: WidgetListing[], offer: WidgetPairing | null): WidgetListing[] {
  if (!offer?.entry || list.some((g) => isWidgetEntry(g.slug))) return list;
  return readable([offer.entry, ...list.map((g) => ({ ...g, section: g.section ?? offer.rest }))]);
}
