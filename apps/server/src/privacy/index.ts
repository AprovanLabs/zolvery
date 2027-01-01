// Where readers of the support, privacy, and terms pages can reach whoever runs this site.
import type { PrivacyContact } from 'zolvery/platform';
import { billing, defineFeature } from '../core/app';

const EMAIL = /^[^\s@<>()[\]",;:?&#%/\\]+@[^\s@<>()[\]",;:?&#%/\\]+\.[^\s@<>()[\]",;:?&#%/\\.]+$/;

export const isEmail = (v: string) => EMAIL.test(v);

/** Reads an email address or an https link. */
export function contact(raw = ''): PrivacyContact['contact'] {
  const v = raw.trim().replace(/^mailto:/i, '');
  if (!v) return null;
  if (isEmail(v)) return { href: `mailto:${v}`, label: v, email: true };
  const url = URL.parse(v);
  if (url?.protocol === 'https:' && !url.username && !url.password)
    return { href: url.href, label: url.host, email: false };
  throw new Error('PRIVACY_CONTACT must be an email address or an https link');
}

export default defineFeature({
  name: 'privacy',
  setup(app) {
    const body: PrivacyContact = { contact: contact(app.config.env.PRIVACY_CONTACT) };
    app.route(
      'GET /api/privacy',
      ({ actor }): PrivacyContact => ({
        ...body,
        ...(billing(app).disclosed(actor) ? { plans: true } : {}),
        ...(app.issuer && !app.config.dev && !app.issuer.forget ? { emailStays: true } : {}),
      }),
    );
  },
});
