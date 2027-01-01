// What the page for choosing a widget's game offers.
import {
  WIDGET_CONTRACT as C,
  type GameSummary,
  isPublic,
  isWidgetEntry,
  isWidgetIcon,
  isWidgetId,
  type WidgetListing,
  widgetSections,
} from 'zolvery/platform';

const words = (v: unknown, most: number) =>
  typeof v === 'string' && v.trim() ? v.trim().slice(0, most) : undefined;

/** A list as a client reads it: bad items are dropped, and bad extras only themselves. */
export function readable(games: unknown): WidgetListing[] {
  if (!Array.isArray(games)) return [];
  const seen = new Set<string>();
  const out: WidgetListing[] = [];
  for (const g of games as WidgetListing[]) {
    if (!g || !isWidgetId(g.slug) || seen.has(g.slug)) continue;
    if (typeof g.name !== 'string' || !g.name) continue;
    seen.add(g.slug);
    out.push({
      slug: g.slug,
      name: g.name,
      path: g.path,
      icon: isWidgetIcon(g.icon) ? g.icon : null,
      subtitle: words(g.subtitle, C.subtitle),
      section: words(g.section, C.section),
    });
  }
  return out.slice(0, C.listedMore);
}

/**
 * Entries and games the catalog doesn't hold, in their sections, then the
 * catalog's games in the list's order.
 */
export function choices(list: readonly WidgetListing[], catalog: readonly GameSummary[]) {
  const known = new Map(catalog.filter(isPublic).map((g) => [g.slug, g]));
  const own: WidgetListing[] = [];
  const games: GameSummary[] = [];
  const titles = new Set<string | undefined>();
  for (const item of list) {
    const g = isWidgetEntry(item.slug) ? undefined : known.get(item.slug);
    if (!g) {
      own.push(item);
      continue;
    }
    titles.add(item.section);
    games.push(g.icon || !item.icon ? g : { ...g, icon: item.icon });
  }
  // Games listed by kind share one heading here, where the catalog's own filters apply.
  const title = titles.size > 1 ? 'Against the computer' : [...titles][0];
  return { sections: widgetSections(own), games, title };
}

/** Where choosing `id` leads. */
export const chosenPath = (id: string) => `${C.pickPath}/${id}`;
export const widgetPath = (id: string) => `/widget/${id}`;
/** The id a choice leads to, or null. */
export function chosenIn(path: string): string | null {
  const id = path.startsWith(`${C.pickPath}/`) ? path.slice(C.pickPath.length + 1) : null;
  return isWidgetId(id) ? id : null;
}
