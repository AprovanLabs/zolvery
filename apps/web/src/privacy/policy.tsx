// What the privacy, terms, and account pages share.
import type { PrivacyContact } from 'zolvery/platform';
import { api, useLoad } from '../app/api';
import { recall, remember } from '../play/memory';
import './privacy.css';

type Contact = PrivacyContact['contact'];

/** The site's private contact. The last one seen stands in offline. */
export function useContact(): Contact | undefined {
  const loaded = useLoad('privacy', async () => {
    const { contact } = await api<PrivacyContact>('/privacy');
    remember('privacy.contact', contact);
    return contact;
  });
  if (loaded.status === 'ready') return loaded.data;
  return recall<Contact>('privacy.contact') ?? (loaded.status === 'loading' ? undefined : null);
}

/** "email a@b.c" or "contact us at example.com". */
export function Reach({ contact: c }: { contact: NonNullable<Contact> }) {
  return (
    <>
      {c.email ? 'email' : 'contact us at'}{' '}
      <a href={c.href} rel="noopener noreferrer">
        {c.label}
      </a>
    </>
  );
}

export function Questions({ about = 'your privacy' }: { about?: string }) {
  const c = useContact();
  if (c === undefined) return null;
  return (
    <>
      <h3>Questions</h3>
      {c ? (
        <p>
          For questions or requests about {about}, <Reach contact={c} />.
        </p>
      ) : (
        <p>
          For questions about this page, open an issue on{' '}
          <a href="https://github.com/AprovanLabs/zolvery/issues" rel="noopener noreferrer">
            GitHub
          </a>
          . Issues are public, so leave out personal details.
        </p>
      )}
    </>
  );
}
