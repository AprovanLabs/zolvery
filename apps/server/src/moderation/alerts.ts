// Emails whoever runs the site when reports or other news for moderators come in,
// at most once per gap for each topic.
import { isReason, REASONS, type TargetKind } from 'zolvery/platform';
import { serviceKey } from '../core/app';
import { BUDGET } from '../core/config';
import type { Store } from '../core/store';
import type { Email, Mail } from '../mail/service';
import { addressIn } from '../mail/ses';

/** The newest report an email covered, and when that email went. */
export const ALERTS_SQL = `CREATE TABLE mod_alerts (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  through INTEGER NOT NULL,
  sent INTEGER NOT NULL
);`;

/** The same for every other topic. */
export const TOPICS_SQL = `CREATE TABLE mod_alert_topics (
  topic TEXT PRIMARY KEY,
  through INTEGER NOT NULL,
  sent INTEGER NOT NULL
);`;

/** News for moderators. Counts only, so nothing a player wrote or is called leaves the site. */
export interface AlertTopic {
  /** A stable name. */
  topic: string;
  /**
   * What happened after `through`, the mark the last email covered, or null when
   * nothing did. The email ends with a link to `/moderation`.
   */
  news(through: number): Promise<{ through: number; subject: string; lines: string[] } | null>;
}

/** The email moderators get about reports, offered by the moderation feature. */
export interface Alerts {
  /** Starts watching a topic in `onStart` or later. Call the result when there is news. */
  watch(t: AlertTopic): () => void;
}
export const ALERTS = serviceKey<Alerts>('alerts');

const KINDS: Record<TargetKind, string> = {
  player: 'Player',
  picture: 'Profile picture',
  entry: 'Leaderboard entry',
  game: 'Game',
  ai: 'AI suggestion',
};

interface Group {
  kind: TargetKind;
  reason: string;
  n: number;
  last: number;
}

/** Where alerts go, or null when they are off. */
export const alertAddress = (env: NodeJS.ProcessEnv) =>
  addressIn('ZOLVERY_REPORT_EMAIL', env.ZOLVERY_REPORT_EMAIL);

const reports = (n: number) => `${n} ${n === 1 ? 'report' : 'reports'}`;

/** Counts only, so nothing a player wrote or is called leaves the site. */
export function alertEmail(to: string, origin: string, groups: Group[], open: number): Email {
  const fresh = groups.reduce((sum, g) => sum + g.n, 0);
  const lines = groups.map(
    (g) =>
      `- ${KINDS[g.kind] ?? 'Other'}: ${isReason(g.reason) ? REASONS[g.reason] : REASONS.other} (${g.n})`,
  );
  return {
    to,
    subject: `${fresh} new ${fresh === 1 ? 'report' : 'reports'} to review on Zolvery`,
    text: [
      `Players sent ${reports(fresh)} since the last email:`,
      '',
      ...lines,
      '',
      `${reports(open)} ${open === 1 ? 'is' : 'are'} open in all.`,
      `Review them at ${origin}/moderation`,
      '',
      'These emails come at most once an hour. Later reports wait for the next one.',
      '',
    ].join('\n'),
  };
}

interface State {
  through: number;
  sent: number;
}
interface Wiring {
  store: Store;
  mail: Mail;
  to: string;
  origin: string;
  now?: () => number;
}

/** Sends one topic's news, paced by `BUDGET.reportAlerts`. */
function paced({
  name,
  mail,
  now = Date.now,
  load,
  save,
  news,
}: {
  name: string;
  mail: Mail;
  now?: () => number;
  load: () => Promise<State | undefined>;
  save: (s: State) => Promise<unknown>;
  news: (through: number) => Promise<{ through: number; email: Email } | null>;
}) {
  const L = BUDGET.reportAlerts;
  // News may have arrived before the server started.
  let due = true;
  let notBefore = 0;
  let pause = L.retryMs;
  let running: Promise<void> | null = null;
  let closed = false;

  async function deliver() {
    due = false;
    try {
      const state = (await load()) ?? { through: 0, sent: 0 };
      if (now() < state.sent + L.gapMs) {
        due = true;
        notBefore = state.sent + L.gapMs;
        return;
      }
      const next = await news(state.through);
      if (!next) return;
      await mail.send(next.email);
      pause = L.retryMs;
      await save({ through: next.through, sent: now() });
    } catch (e) {
      due = true;
      notBefore = now() + pause;
      pause = Math.min(pause * 2, L.gapMs);
      console.error(`${name}:`, e instanceof Error ? e.message : e);
    }
  }

  /** Sends what is waiting, if it is time. Never rejects. */
  function check(): Promise<void> {
    if (running) return running;
    if (closed || !due || now() < notBefore) return Promise.resolve();
    running = deliver().finally(() => {
      running = null;
    });
    return running;
  }

  return {
    check,
    /** Call once something new is stored. */
    arrived() {
      due = true;
      return check();
    },
    /** Waits for an email under way and starts no more. */
    async close() {
      closed = true;
      await running;
    },
  };
}

export function reportAlerts({ store, mail, to, origin, now }: Wiring) {
  return paced({
    name: 'Report alerts',
    mail,
    now,
    load: () => store.get<State>('SELECT through, sent FROM mod_alerts WHERE id = 1'),
    save: (s) =>
      store.run(
        `INSERT INTO mod_alerts (id, through, sent) VALUES (1, ?, ?)
         ON CONFLICT (id) DO UPDATE SET through = excluded.through, sent = excluded.sent`,
        s.through,
        s.sent,
      ),
    async news(through) {
      const groups = await store.all<Group>(
        `SELECT t.kind, r.reason, count(*) AS n, max(r.id) AS last
         FROM mod_reports r JOIN mod_targets t ON t.key = r.target
         WHERE r.closed IS NULL AND r.id > ?
         GROUP BY t.kind, r.reason ORDER BY n DESC, t.kind, r.reason`,
        through,
      );
      if (!groups.length) return null;
      const { n } = (await store.get<{ n: number }>(
        'SELECT count(*) AS n FROM mod_reports WHERE closed IS NULL',
      ))!;
      return {
        through: Math.max(...groups.map((g) => g.last)),
        email: alertEmail(to, origin, groups, n),
      };
    },
  });
}

export function topicAlerts({ topic, news }: AlertTopic, { store, mail, to, origin, now }: Wiring) {
  return paced({
    name: `Alerts about ${topic}`,
    mail,
    now,
    load: () =>
      store.get<State>('SELECT through, sent FROM mod_alert_topics WHERE topic = ?', topic),
    save: (s) =>
      store.run(
        `INSERT INTO mod_alert_topics (topic, through, sent) VALUES (?, ?, ?)
         ON CONFLICT (topic) DO UPDATE SET through = excluded.through, sent = excluded.sent`,
        topic,
        s.through,
        s.sent,
      ),
    async news(through) {
      const next = await news(through);
      if (!next) return null;
      const text = [...next.lines, '', `Review them at ${origin}/moderation`, ''].join('\n');
      return { through: next.through, email: { to, subject: next.subject, text } };
    },
  });
}
