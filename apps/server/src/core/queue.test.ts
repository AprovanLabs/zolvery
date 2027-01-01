import { describe, expect, it } from 'vitest';
import { createRulesQueue, inProcess } from './queue';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** A queue whose runs take the milliseconds named after the colon in the program. */
function setup(behind = { share: 0.25, mostMs: 400, waitMs: 5000 }) {
  const ran: string[] = [];
  const q = createRulesQueue(
    () =>
      inProcess({
        async run(p) {
          ran.push(p);
          await sleep(Number(p.split(':')[1] ?? 0));
          return p;
        },
      }),
    { queue: 8, waitMs: 2000, timeoutMs: 5000, idleMs: 1000, behind },
  );
  return { q, ran };
}

describe('rules that wait behind others', () => {
  it('lets live runs go first and counts only its own time', async () => {
    const { q, ran } = setup();
    const checks = q.behind();
    await checks.run('c0:200', []);
    const before = checks.spent();
    expect(before).toBeGreaterThanOrEqual(190);
    const all = [q.run('a:300', []), checks.run('c1:20', []), q.run('b:10', []), q.run('c:10', [])];
    expect(q.stats().waiting).toBe(3);
    await Promise.all(all);
    expect(ran).toEqual(['c0:200', 'a:300', 'b:10', 'c:10', 'c1:20']);
    expect(checks.spent() - before).toBeLessThan(250);
    expect(q.stats().waiting).toBe(0);
    q.close();
  });

  it('keeps a share while live runs never stop', async () => {
    const { q, ran } = setup();
    const checks = q.behind();
    let stop = false;
    const live = async () => {
      while (!stop) await q.run('live:20', []);
    };
    const players = [live(), live(), live()];
    const began = performance.now();
    for (let i = 0; i < 5; i++) await checks.run('check:20', []);
    const took = performance.now() - began;
    stop = true;
    await Promise.all(players);
    // A quarter of the time: about three live runs for each check.
    const others = ran.filter((p) => p.startsWith('live')).length;
    expect(others).toBeGreaterThanOrEqual(6);
    expect(others).toBeLessThan(60);
    expect(checks.spent()).toBeLessThan(took * 0.8);
    q.close();
  });

  it('credits one long live run in full', async () => {
    const { q, ran } = setup({ share: 0.5, mostMs: 1000, waitMs: 5000 });
    const checks = q.behind();
    await Promise.all([
      q.run('turn:300', []),
      checks.run('c1:100', []),
      checks.run('c2:100', []),
      q.run('next:10', []),
    ]);
    expect(ran).toEqual(['turn:300', 'c1:100', 'c2:100', 'next:10']);
    q.close();
  });

  it('refuses waiting runs as busy when closed or kept waiting too long', async () => {
    const { q } = setup({ share: 0.25, mostMs: 400, waitMs: 30 });
    const checks = q.behind();
    const first = q.run('a:200', []);
    await expect(checks.run('c', [])).rejects.toMatchObject({ kind: 'busy' });
    expect(checks.spent()).toBe(0);
    await first;
    const second = q.run('b:100', []).catch((e) => e);
    const waiting = [checks.run('c', []), q.run('d', [])].map((p) => p.catch((e) => e));
    q.close();
    expect(await Promise.all(waiting)).toMatchObject([{ kind: 'busy' }, { kind: 'busy' }]);
    await second;
    await expect(q.run('e', [])).rejects.toMatchObject({ kind: 'busy' });
  });
});
