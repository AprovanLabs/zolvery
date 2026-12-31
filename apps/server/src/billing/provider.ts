// What billing needs from whoever takes the money.
import { createHmac, timingSafeEqual } from 'node:crypto';
import type { IncomingHttpHeaders } from 'node:http';
import type { Offer } from 'zolvery/platform';
import { BUDGET } from '../core/config';
import { HttpError } from '../core/http';

/** A subscription as the provider has it now. Times are in ms. */
export interface Remote {
  id: string;
  customer: string;
  /** The account checkout was opened for. */
  player: string | null;
  /** Null for something Zolvery doesn't sell. */
  offer: Offer | null;
  /** `pending` before the first payment goes through. `late` while a renewal is retried. */
  status: 'active' | 'late' | 'pending' | 'ended';
  created: number;
  /** The current period. */
  from: number;
  until: number;
  renews: boolean;
}

export interface CheckoutRequest {
  player: string;
  customer: string;
  offer: Offer;
  /** Absolute addresses to return to. */
  done: string;
  back: string;
  expires: number;
}

/** What a webhook asks billing to look at. */
export type News =
  | { kind: 'subscription'; id: string }
  /** A payment was refunded in full or disputed. */
  | { kind: 'reversed'; charge: string; why: 'refund' | 'dispute' }
  | { kind: 'other' };

export interface PaymentEvent {
  id: string;
  news: News;
}

export interface PaymentProvider {
  /** Names the grants it gives. */
  readonly name: string;
  readonly pretend?: true;
  /** True when real money changes hands. */
  readonly real?: true;
  /** Offers it has prices for. */
  sells(offer: Offer): boolean;
  customer(player: string): Promise<string>;
  checkout(r: CheckoutRequest): Promise<{ id: string; to: string }>;
  /** Closes a checkout. Returns the subscription it made if it was already paid. */
  close(checkout: string): Promise<string | null>;
  portal(customer: string, back: string): Promise<string>;
  /** Null when the provider has no such subscription. */
  get(id: string): Promise<Remote | null>;
  /** Subscriptions that haven't ended, of one customer or of everyone. */
  live(customer?: string): AsyncIterable<Remote>;
  renew(id: string, renews: boolean): Promise<Remote>;
  /** Ends a subscription now. Fine when it already ended. */
  end(id: string): Promise<void>;
  /** Who paid a charge, and when. */
  charge(id: string): Promise<{ customer: string | null; at: number } | null>;
  /** Verifies and reads a webhook. Throws a 400 when it isn't genuine. */
  event(raw: Buffer, headers: IncomingHttpHeaders): PaymentEvent;
}

export const unavailable = () =>
  new HttpError(503, "Payments aren't available right now. Try again in a moment.");

const mac = (secret: string, t: number | string, raw: Buffer | string) =>
  createHmac('sha256', secret).update(`${t}.`).update(raw).digest();

/** The header Stripe signs webhooks with. */
export const SIGNATURE = 'stripe-signature';
export const sign = (secret: string, raw: string, now = Date.now()) => {
  const t = Math.floor(now / 1000);
  return `t=${t},v1=${mac(secret, t, raw).toString('hex')}`;
};

/** Reads a webhook body signed as Stripe signs them. */
export function verified(
  secret: string,
  raw: Buffer,
  headers: IncomingHttpHeaders,
  now = Date.now(),
) {
  const refuse = () => new HttpError(400, 'Bad signature');
  const header = headers[SIGNATURE];
  if (typeof header !== 'string') throw refuse();
  const parts = header.split(',').map((p) => p.trim().split('='));
  const t = parts.find(([k]) => k === 't')?.[1] ?? '';
  if (!/^\d{1,12}$/.test(t) || Math.abs(now - Number(t) * 1000) > BUDGET.billing.signatureMs)
    throw refuse();
  const want = mac(secret, t, raw);
  const good = parts.some(
    ([k, v]) =>
      k === 'v1' && /^[0-9a-f]{64}$/.test(v ?? '') && timingSafeEqual(Buffer.from(v, 'hex'), want),
  );
  if (!good) throw refuse();
  try {
    return JSON.parse(raw.toString());
  } catch {
    throw new HttpError(400, 'That is not valid JSON');
  }
}
