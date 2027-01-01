// Emails whoever runs the site when reports come in, at most once per gap.
import { isReason, REASONS, type TargetKind } from 'zolvery/platform';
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

export function reportAlerts({
  store,
  mail,
  to,
  origin,
  now = Date.now,
}: {
  store: Store;
  mail: Mail;
  to: string;
  origin: string;
  now?: () => number;
}) {
  const L = BUDGET.reportAlerts;
  // Reports may have arrived before the server started.
  let due = true;
  let notBefore = 0;
  let pause = L.retryMs;
  let running: Promise<void> | null = null;
  let closed = false;

  async function deliver() {
    due = false;
    try {
      const state = (await store.get<{ through: number; sent: number }>(
        'SELECT through, sent FROM mod_alerts WHERE id = 1',
      )) ?? { through: 0, sent: 0 };
      if (now() < state.sent + L.gapMs) {
        due = true;
        notBefore = state.sent + L.gapMs;
        return;
      }
      const groups = await store.all<Group>(
        `SELECT t.kind, r.reason, count(*) AS n, max(r.id) AS last
         FROM mod_reports r JOIN mod_targets t ON t.key = r.target
         WHERE r.closed IS NULL AND r.id > ?
         GROUP BY t.kind, r.reason ORDER BY n DESC, t.kind, r.reason`,
        state.through,
      );
      if (!groups.length) return;
      const { n } = (await store.get<{ n: number }>(
        'SELECT count(*) AS n FROM mod_reports WHERE closed IS NULL',
      ))!;
      await mail.send(alertEmail(to, origin, groups, n));
      pause = L.retryMs;
      const through = Math.max(...groups.map((g) => g.last));
      await store.run(
        `INSERT INTO mod_alerts (id, through, sent) VALUES (1, ?, ?)
         ON CONFLICT (id) DO UPDATE SET through = excluded.through, sent = excluded.sent`,
        through,
        now(),
      );
    } catch (e) {
      due = true;
      notBefore = now() + pause;
      pause = Math.min(pause * 2, L.gapMs);
      console.error('Report alerts:', e instanceof Error ? e.message : e);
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
    /** Call once a new report is stored. */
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
