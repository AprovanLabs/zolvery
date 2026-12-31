import { afterEach, expect, it, vi } from 'vitest';
import { host, setHost } from './host';

const link = { url: 'https://z.test/t', title: 'T', text: 'Your turn' };

function device(touch: boolean, share?: (d: object) => Promise<void>, copies = true) {
  const writeText = vi.fn(async () => {
    if (!copies) throw new Error('no');
  });
  vi.stubGlobal('navigator', { share, clipboard: { writeText } });
  vi.stubGlobal('matchMedia', () => ({ matches: touch }));
  return writeText;
}
afterEach(() => {
  vi.unstubAllGlobals();
  setHost(null);
});

it('opens the share sheet on touch screens', async () => {
  const share = vi.fn(async () => {});
  device(true, share);
  expect(host.sheet()).toBe(true);
  expect(await host.share(link)).toBe('sent');
  expect(share).toHaveBeenLastCalledWith(link);
  await host.share({ ...link, bare: true, table: { id: 'x' } });
  expect(share).toHaveBeenLastCalledWith({ url: link.url });
});

it('respects a dismissed sheet and copies when the sheet fails', async () => {
  const copied = device(true, async () => {
    throw Object.assign(new Error(), { name: 'AbortError' });
  });
  expect(await host.share(link)).toBe('cancelled');
  expect(copied).not.toHaveBeenCalled();
  device(true, async () => {
    throw new Error('refused');
  });
  expect(await host.share(link)).toBe('copied');
});

it('copies elsewhere', async () => {
  const copied = device(false, async () => {});
  expect(host.sheet()).toBe(false);
  expect(await host.share(link)).toBe('copied');
  expect(copied).toHaveBeenLastCalledWith('Your turn\nhttps://z.test/t');
  await host.share({ ...link, bare: true });
  expect(copied).toHaveBeenLastCalledWith(link.url);
  device(false, undefined, false);
  expect(await host.share(link)).toBe('failed');
});

it('lets a native host take over', async () => {
  device(false);
  const share = vi.fn(async () => 'sent' as const);
  setHost({ sheet: () => true, share });
  const turn = { ...link, table: { id: 'x', match: 'm', seq: 3 } };
  expect(host.sheet()).toBe(true);
  expect(await host.share(turn)).toBe('sent');
  expect(share).toHaveBeenCalledWith(turn);
  setHost(null);
  expect(host.sheet()).toBe(false);
});
