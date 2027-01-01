import { afterEach, expect, it, vi } from 'vitest';
import { defineFeature } from '../core/app';
import { BUDGET } from '../core/config';
import { type Email, MAIL } from '../mail/service';
import { arena } from '../matches/testing';
import moderation from '.';
import { alertAddress, reportAlerts } from './alerts';

const L = BUDGET.reportAlerts;
let s: Awaited<ReturnType<typeof arena>>;
let sent: Email[];
let failing: boolean;
const mail = {
  async send(e: Email) {
    if (failing) throw new Error('down');
    sent.push(e);
  },
};
const mailbox = defineFeature({ name: 'mail', setup: (app) => app.services.provide(MAIL, mail) });

async function start(features = [moderation], env: NodeJS.ProcessEnv = {}) {
  sent = [];
  failing = false;
  s = await arena({}, ['ann', 'bob', 'cat'], features, env);
}
afterEach(async () => {
  vi.restoreAllMocks();
  await s?.close();
});

const report = async (who: string, about: string, reason = 'spam') =>
  expect(
    (
      await s.as(who)('/reports', {
        target: { kind: 'player', player: s.ids[about] },
        reason,
        note: 'A private note',
      })
    ).status,
  ).toBe(200);

function alerts() {
  const clock = { t: 1_800_000_000_000 };
  const make = () =>
    reportAlerts({
      store: s.app.store,
      mail,
      to: 'help@example.com',
      origin: 'https://example.com',
      now: () => clock.t,
    });
  return { clock, make, a: make() };
}

it('takes the address only from its own setting', () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  const PRIVACY_CONTACT = 'help@example.com';
  expect(alertAddress({})).toBeNull();
  expect(alertAddress({ PRIVACY_CONTACT })).toBeNull();
  expect(alertAddress({ PRIVACY_CONTACT, ZOLVERY_REPORT_EMAIL: 'mod@example.com' })).toBe(
    'mod@example.com',
  );
  expect(alertAddress({ PRIVACY_CONTACT, ZOLVERY_REPORT_EMAIL: 'nobody' })).toBeNull();
  expect(warn).toHaveBeenCalledWith(expect.stringContaining('ZOLVERY_REPORT_EMAIL'));
});

it('emails the address when a report comes in, without names or notes', async () => {
  await start([mailbox, moderation], { ZOLVERY_REPORT_EMAIL: 'help@example.com' });
  await report('ann', 'bob');
  await vi.waitFor(() => expect(sent).toHaveLength(1));
  expect(sent[0].to).toBe('help@example.com');
  expect(sent[0].subject).toBe('1 new report to review on Zolvery');
  expect(sent[0].text).toContain('- Player: Spam or scam (1)');
  expect(sent[0].text).toContain(`${s.app.config.origin}/moderation`);
  expect(JSON.stringify(sent)).not.toMatch(/Ann|Bob|private note/);
  await report('cat', 'bob');
  await new Promise((r) => setTimeout(r, 20));
  expect(sent).toHaveLength(1);
});

it('stays off without an address', async () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  await start([mailbox, moderation], { PRIVACY_CONTACT: 'help@example.com' });
  expect(warn).toHaveBeenCalledWith(expect.stringContaining('ZOLVERY_REPORT_EMAIL'));
  await report('ann', 'bob');
  expect(sent).toEqual([]);
});

it('batches later reports into the next email, across restarts', async () => {
  await start();
  const { clock, make, a } = alerts();
  await a.check();
  expect(sent).toHaveLength(0);
  await report('ann', 'bob');
  await Promise.all([a.arrived(), a.arrived(), a.check()]);
  expect(sent).toHaveLength(1);

  await report('cat', 'bob');
  await report('bob', 'ann', 'cheating');
  await a.arrived();
  const again = make();
  await again.check();
  expect(sent).toHaveLength(1);

  clock.t += L.gapMs;
  await again.check();
  expect(sent).toHaveLength(2);
  expect(sent[1].subject).toBe('2 new reports to review on Zolvery');
  expect(sent[1].text).toContain('- Player: Cheating (1)');
  expect(sent[1].text).toContain('3 reports are open in all.');

  clock.t += L.gapMs;
  await make().check();
  expect(sent).toHaveLength(2);
});

it('skips reports a moderator already closed', async () => {
  await start();
  const { a } = alerts();
  await report('ann', 'bob');
  const [c] = (await s.as('mod')('/moderation')).body.cases;
  await s.as('mod')(`/moderation/${c.subject.key}`, { action: 'dismiss' });
  await a.arrived();
  expect(sent).toEqual([]);
});

it('backs off after failures, up to an hour', async () => {
  await start();
  const error = vi.spyOn(console, 'error').mockImplementation(() => {});
  const { clock, a } = alerts();
  failing = true;
  await report('ann', 'bob');
  await a.arrived();
  const pauses = [5, 10, 20, 40, 60, 60].map((m) => m * 60_000);
  for (const [i, pause] of pauses.entries()) {
    expect(error).toHaveBeenCalledTimes(i + 1);
    clock.t += pause - 1;
    await a.arrived();
    expect(error).toHaveBeenCalledTimes(i + 1);
    clock.t += 1;
    if (i === pauses.length - 1) failing = false;
    await a.check();
  }
  expect(sent).toHaveLength(1);

  // A success starts the pauses over.
  clock.t += L.gapMs;
  failing = true;
  await report('cat', 'bob');
  await a.arrived();
  failing = false;
  clock.t += L.retryMs;
  await a.check();
  expect(sent).toHaveLength(2);
});
