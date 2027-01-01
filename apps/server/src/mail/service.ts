import { serviceKey } from '../core/app';

/** One plain-text email to one address. */
export interface Email {
  to: string;
  subject: string;
  text: string;
}

/** Sends email from the site. Absent while email is off. */
export interface Mail {
  /** Throws when the email wasn't accepted. */
  send(email: Email): Promise<void>;
}
export const MAIL = serviceKey<Mail>('mail');
