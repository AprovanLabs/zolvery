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

it('offers Messages on a Mac', () => {
  vi.stubGlobal('navigator', { userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)' });
  expect(host.message?.(link)).toBe('sms:&body=Your%20turn%0Ahttps%3A%2F%2Fz.test%2Ft');
  expect(host.message?.({ ...link, bare: true })).toBe('sms:&body=https%3A%2F%2Fz.test%2Ft');
  vi.stubGlobal('navigator', { userAgent: 'Mozilla/5.0 (Windows NT 10.0)' });
  expect(host.message?.(link)).toBeNull();
});

it('leaves sending to a chat app that announces itself', async () => {
  const share = vi.fn(async () => {});
  device(false, share);
  vi.stubGlobal('location', { origin: 'https://z.test' });
  vi.stubGlobal('__zolveryHost', { origin: 'https://z.test', chat: true });
  vi.resetModules();
  const { host: inside } = await import('./host');
  expect(inside.chat).toBe(true);
  expect(inside.alerts).toBeNull();
  expect(await inside.share(link)).toBe('sent');
  expect(share).toHaveBeenCalledWith({ url: link.url });
  // Installed apps read only the long form.
  await inside.share({ ...link, url: 'https://z.test/t/x', table: { id: 'x' } });
  expect(share).toHaveBeenLastCalledWith({ url: 'https://z.test/table/x' });
  await inside.share({ ...link, table: { id: 'x', match: 'm', seq: 3 } });
  expect(share).toHaveBeenLastCalledWith({ url: 'https://z.test/table/x?turn=m.3' });

  vi.stubGlobal('__zolveryHost', { origin: 'https://other.test', chat: true });
  vi.resetModules();
  expect((await import('./host')).host.chat).toBe(false);
});
