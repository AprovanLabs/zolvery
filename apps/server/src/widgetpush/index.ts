// Tells widgets to refresh when one of their player's matches changes.
import type { Subscribe } from 'zolvery/platform';
import { defineFeature } from '../core/app';
import { BUDGET } from '../core/config';
import { limiter } from '../core/limit';
import { cache } from '../core/shared';
import { MATCHES, type MatchRecord } from '../matches/service';
import { type Delivery, type Device, NOTIFICATIONS } from '../notifications/service';
import { TABLES } from '../tables/events';
import { WIDGET_KEYS, type WidgetReach } from '../widgetkeys/service';
import { type Visit, WIDGET_PUSH } from './service';

const DAY = 86_400_000;

interface Target extends Device {
  via: string;
}

/** The latest change to one match. `n` orders changes and requests. */
interface Change {
  n: number;
  /** The device that made it. */
  by?: string;
}

interface Waiting {
  changes: Map<string, Change>;
  timer?: NodeJS.Timeout;
  retried: boolean;
}

interface Seen {
  /** Changes up to here are known, in every match and in single ones. */
  all: number;
  some: Map<string, number>;
  last: number;
  since: number;
  count: number;
}

interface Acting {
  player: string;
  id: string;
  table: string;
  match: string;
}

export default defineFeature({
  name: 'widgetpush',
  after: ['matches', 'tables', 'notifications', 'widgetkeys'],
  setup(app) {
    const L = BUDGET.widgetPush;
    const matches = app.services.get(MATCHES);
    const tables = app.services.get(TABLES);
    const notifications = app.services.get(NOTIFICATIONS);
    const keys = app.services.get(WIDGET_KEYS);

    let clock = 0;
    let closed = false;
    const waiting = new Map<string, Waiting>();
    const devices = cache<string, Seen>(L.devices);
    const acting = new Set<Acting>();
    const queue: string[] = [];
    let busy = 0;
    let idlers: (() => void)[] = [];
    let over = false;
    const overall = limiter(L.perMinute, 60_000, Date.now, () => {
      over = true;
    });

    const device = (id: string) => {
      let d = devices.get(id);
      if (!d) {
        d = { all: 0, some: new Map(), last: 0, since: 0, count: 0 };
        devices.set(id, d);
      }
      return d;
    };
    const unseen = (id: string, changes: Map<string, Change>) => {
      const d = device(id);
      return [...changes].flatMap(([m, c]) =>
        c.by !== id && c.n > d.all && c.n > (d.some.get(m) ?? 0) ? [m] : [],
      );
    };

    const settle = () => {
      if (waiting.size || busy) return;
      for (const fn of idlers) fn();
      idlers = [];
    };
    const later = (player: string, w: Waiting, ms: number) => {
      clearTimeout(w.timer);
      w.timer = setTimeout(() => {
        w.timer = undefined;
        queue.push(player);
        pump();
      }, ms).unref();
    };
    const pump = () => {
      while (busy < L.inFlight && queue.length) {
        const player = queue.shift()!;
        busy++;
        serve(player)
          .catch((e) => {
            console.error(e);
            clearTimeout(waiting.get(player)?.timer);
            waiting.delete(player);
          })
          .finally(() => {
            busy--;
            pump();
          });
      }
      settle();
    };

    function changed(player: string | null | undefined, match: string, table?: string) {
      if (closed || !player || !keys.reaches(player)) return;
      let w = waiting.get(player);
      if (!w) {
        if (waiting.size >= L.waiting) return;
        w = { changes: new Map(), retried: false };
        waiting.set(player, w);
        later(player, w, L.waitMs);
      }
      const by = [...acting].find(
        (a) => a.player === player && (a.match === match || a.table === table),
      )?.id;
      w.changes.delete(match);
      w.changes.set(match, { n: ++clock, by });
      if (w.changes.size > L.changes) w.changes.delete(w.changes.keys().next().value!);
    }

    async function wake(player: string, r: WidgetReach): Promise<Delivery> {
      const t = JSON.parse(r.to) as Target;
      const via = notifications.transport(t.via);
      if (!via?.wake) return 'failed';
      const out = await via
        .wake({ endpoint: t.endpoint, keys: t.keys }, L.ttl)
        .catch((): Delivery => 'retry');
      if (out === 'gone' && !closed) await keys.forget(player, r);
      return out;
    }

    async function serve(player: string) {
      const w = waiting.get(player);
      if (!w) return;
      const upTo = clock;
      const changes = new Map(w.changes);
      const delays: number[] = [];
      let retry = false;
      const found = await keys.reach(player);
      const due = (found?.keys ?? []).filter((r) => unseen(r.id, changes).length);
      if (found && due.length && !closed) {
        // Only matches a widget may show: unhurried, open to the player, nobody blocked.
        const shown = new Set(
          (
            await tables.recent(found.actor, {
              endedSince: Date.now() - BUDGET.widgetMatches.endedMs,
              limit: 50,
            })
          ).map((t) => t.brief.match?.id),
        );
        for (const m of changes.keys()) if (!shown.has(m)) changes.delete(m);
        await Promise.all(
          due.map(async (r) => {
            if (closed || !unseen(r.id, changes).length) return;
            const d = device(r.id);
            const now = Date.now();
            if (now - d.since >= DAY) Object.assign(d, { since: now, count: 0 });
            if (d.count >= L.perDay) {
              d.all = upTo;
              return;
            }
            const wait = d.last + L.gapMs - now;
            if (d.last && wait > 0) {
              delays.push(wait);
              return;
            }
            over = false;
            overall('all');
            if (over) {
              d.all = upTo;
              return;
            }
            d.last = now;
            d.count++;
            const out = await wake(player, r);
            if (out === 'retry' && !w.retried) {
              d.last = 0;
              d.count--;
              delays.push(L.retryMs);
              retry = true;
              return;
            }
            d.all = Math.max(d.all, upTo);
          }),
        );
      }
      if (closed) return;
      if (delays.length) {
        w.retried ||= retry;
        return later(player, w, Math.min(...delays));
      }
      for (const [m, c] of w.changes) if (c.n <= upTo) w.changes.delete(m);
      if (w.changes.size) {
        w.retried = false;
        return later(player, w, L.waitMs);
      }
      waiting.delete(player);
    }

    const hear = async (r: MatchRecord) => {
      if (r.solo || r.direct || r.device || r.mode !== 'live') return;
      for (const s of r.seats) changed(s.player, r.id);
    };
    const stops = [
      matches.onMove(hear),
      tables.on((e) => {
        const m = e.table.match;
        if (e.table.pace !== 'unhurried' || !m) return;
        if (e.kind !== 'started' && e.kind !== 'rematch') return;
        for (const s of m.seats) changed(s.player, m.id, e.table.id);
      }),
    ];
    app.onClose(() => {
      closed = true;
      for (const stop of stops) stop();
      for (const w of waiting.values()) clearTimeout(w.timer);
      waiting.clear();
      queue.length = 0;
      settle();
    });

    function target(push: unknown): Target | null {
      if (!push || typeof push !== 'object') return null;
      const o = push as Partial<Subscribe>;
      const via = typeof o.transport === 'string' ? notifications.transport(o.transport) : null;
      if (!via?.wake) return null;
      try {
        return { via: o.transport!, ...via.accept(o) };
      } catch {
        return null;
      }
    }

    app.services.provide(WIDGET_PUSH, {
      async visit(h, push) {
        const t = target(push);
        if (!t) return null;
        const kept = await keys.keep(h, JSON.stringify(t)).catch((e) => {
          if (!(e?.status < 500)) console.error(e);
          return false;
        });
        if (!kept) return null;
        const began = clock;
        let mine: Acting | null = null;
        const end = () => {
          if (mine) acting.delete(mine);
          mine = null;
        };
        const v: Visit = {
          acting(table, match) {
            end();
            mine = { player: h.actor.id!, id: h.id, table, match };
            acting.add(mine);
          },
          async done({ all, match }) {
            // News of a rematch can trail behind it.
            if (mine) await tables.told();
            const d = device(h.id);
            if (all) d.all = Math.max(d.all, began);
            if (match) {
              d.some.delete(match);
              d.some.set(match, began);
              if (d.some.size > L.changes) d.some.delete(d.some.keys().next().value!);
            }
            end();
          },
          end,
        };
        return v;
      },
      async idle() {
        await tables.told();
        await new Promise<void>((done) => {
          idlers.push(done);
          settle();
        });
      },
    });
  },
});
