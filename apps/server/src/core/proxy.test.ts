import type { IncomingMessage } from 'node:http';
import { describe, expect, it } from 'vitest';
import { defineFeature } from './app';
import { loadConfig } from './config';
import { clientIp, trustedProxies } from './proxy';
import { testServer } from './testing';

const req = (peer: string, xff?: string) =>
  ({
    socket: { remoteAddress: peer },
    headers: xff === undefined ? {} : { 'x-forwarded-for': xff },
  }) as IncomingMessage;

describe('trusted proxies', () => {
  const trusted = trustedProxies('private');

  it('ignores forwarded addresses from untrusted peers', () => {
    expect(clientIp(req('172.18.0.2', '203.0.113.9'), trustedProxies())).toBe('172.18.0.2');
    expect(clientIp(req('198.51.100.1', '203.0.113.9'), trusted)).toBe('198.51.100.1');
  });

  it('takes the nearest untrusted hop', () => {
    expect(clientIp(req('::ffff:172.18.0.2', '203.0.113.9'), trusted)).toBe('203.0.113.9');
    expect(clientIp(req('172.18.0.2', '1.1.1.1, 203.0.113.9, 10.0.0.5'), trusted)).toBe(
      '203.0.113.9',
    );
    expect(clientIp(req('::1', '2001:DB8:0::1'), trusted)).toBe('2001:db8::1');
    expect(clientIp(req('172.18.0.2'), trusted)).toBe('172.18.0.2');
    expect(clientIp(req('172.18.0.2', '203.0.113.9, junk'), trusted)).toBe('172.18.0.2');
  });

  it('reads addresses and ranges', () => {
    const t = trustedProxies('192.0.2.7, 2001:db8::/32');
    expect([t('192.0.2.7'), t('192.0.2.8'), t('2001:db8::5')]).toEqual([true, false, true]);
    for (const bad of ['caddy', '10.0.0.0/33', '10.0.0.0/', '10.0.0.0/8/8', '*'])
      expect(() => trustedProxies(bad)).toThrow(/TRUSTED_PROXIES/);
  });

  it('is configured and offered to features', async () => {
    expect(() => loadConfig({ ZOLVERY_DEV: '1', TRUSTED_PROXIES: 'private' })).toThrow();
    expect(() => loadConfig({ NODE_ENV: 'production' })).toThrow(/ORIGIN/);
    const who = defineFeature({
      name: 'who',
      setup: (app) => app.route('GET /api/ip', ({ req }) => app.clientIp(req)),
    });
    const s = await testServer([who], {
      env: { ZOLVERY_DEV: '0', TRUSTED_PROXIES: '127.0.0.1' },
    });
    try {
      const r = await s.call('/api/ip', undefined, { 'x-forwarded-for': '203.0.113.9' });
      expect(r.body).toBe('203.0.113.9');
    } finally {
      await s.close();
    }
  });
});
