// What the privacy, terms, and account pages share.
import type { PrivacyContact } from 'zolvery/platform';
import { api, useLoad } from '../app/api';
import { recall, remember } from '../app/memory';
import './privacy.css';

type Contact = PrivacyContact['contact'];

/** What this server adds to the privacy page. The last contact seen stands in offline. */
export function usePrivacy(): { contact: Contact | undefined; plans: boolean } {
  const loaded = useLoad('privacy', async () => {
    const got = await api<PrivacyContact>('/privacy');
    remember('privacy.contact', got.contact);
    return got;
  });
  if (loaded.status === 'ready')
    return { contact: loaded.data.contact, plans: !!loaded.data.plans };
  return {
    contact: recall<Contact>('privacy.contact') ?? (loaded.status === 'loading' ? undefined : null),
    plans: false,
  };
}

/** The site's private contact. */
export const useContact = (): Contact | undefined => usePrivacy().contact;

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
