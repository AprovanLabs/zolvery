import { expect, it } from 'vitest';
import { testServer } from '../core/testing';
import privacy, { contact } from '.';

it('serves the configured contact', async () => {
  const s = await testServer([privacy], { env: { PRIVACY_CONTACT: 'privacy@example.com' } });
  expect((await s.call('/api/privacy')).body).toEqual({
    contact: { href: 'mailto:privacy@example.com', label: 'privacy@example.com', email: true },
  });
  await s.close();
  const none = await testServer([privacy]);
  expect((await none.call('/api/privacy')).body).toEqual({ contact: null });
  await none.close();
});

it('accepts email and https links only', () => {
  expect(contact(' mailto:a+b@example.com ')?.href).toBe('mailto:a+b@example.com');
  expect(contact('https://example.com/help')).toEqual({
    href: 'https://example.com/help',
    label: 'example.com',
    email: false,
  });
  for (const bad of ['nobody', 'http://example.com', 'javascript:alert(1)', 'a@b.c?bcc=x@y.z'])
    expect(() => contact(bad)).toThrow('PRIVACY_CONTACT');
});
