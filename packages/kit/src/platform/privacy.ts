/** `GET /api/privacy` */
export interface PrivacyContact {
  /** A private way to reach whoever runs the site, when one is configured. */
  contact: { href: string; label: string; email: boolean } | null;
  /** True when the reader should see how paid plans handle data. */
  plans?: true;
}
