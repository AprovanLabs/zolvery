import { expect, it } from 'vitest';
import { type Owned, synced } from './synced';

const settle = () => new Promise((r) => setTimeout(r, 0));

function setup() {
  const server = { account: 'ann', value: false, down: false, saved: [] as boolean[] };
  const answer = (): Owned<boolean> => {
    if (server.down) throw new Error('Down');
    return { account: server.account, value: server.value };
  };
  const s = synced<boolean>({
    get: async () => answer(),
    save: async ({ value }) => {
      if (server.down) throw new Error('Down');
      server.saved.push(value);
      server.value = value;
      return answer();
    },
    explain: (e) => (e as Error).message,
  });
  s.open('ann');
  return { s, server };
}

it('shows a change at once and saves the last of several', async () => {
  const { s, server } = setup();
  expect(s.get().value).toBeUndefined();
  await s.load();
  expect(s.get()).toMatchObject({ value: false, arrived: false });
  s.set(true);
  s.set(false);
  s.set(true);
  expect(s.get()).toMatchObject({ value: true, arrived: false });
  await settle();
  expect(server.saved).toEqual([true]);
  expect(s.get()).toMatchObject({ value: true, arrived: false });
});

it('follows changes made elsewhere', async () => {
  const { s, server } = setup();
  await s.load();
  server.value = true;
  await s.load();
  expect(s.get()).toMatchObject({ value: true, arrived: true });
  server.down = true;
  await s.load();
  expect(s.get().value).toBe(true);
});

it('goes back when a change fails', async () => {
  const { s, server } = setup();
  server.value = true;
  await s.load();
  server.down = true;
  s.set(false);
  expect(s.get().value).toBe(false);
  await settle();
  expect(s.get()).toMatchObject({ value: true, arrived: true, problem: 'Down' });
  s.dismiss();
  expect(s.get().problem).toBeNull();
});

it('keeps a change made while loading', async () => {
  const { s, server } = setup();
  s.learn({ account: 'ann', value: false });
  const loading = s.load();
  s.set(true);
  await loading;
  expect(s.get().value).toBe(true);
  await s.load();
  expect(server.value).toBe(true);
  expect(s.get()).toMatchObject({ value: true, arrived: false });
});

it("never takes another account's value", async () => {
  const { s, server } = setup();
  server.account = 'bob';
  server.value = true;
  await s.load();
  s.learn({ account: 'bob', value: true });
  expect(s.get().value).toBeUndefined();
  s.open('bob');
  await s.load();
  expect(s.get()).toMatchObject({ account: 'bob', value: true });
});
