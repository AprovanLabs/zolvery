// A stand-in for the App Store's signing chain, made fresh for each test run.
import { generateKeyPairSync, type KeyObject, randomBytes, sign } from 'node:crypto';
import { IOS_APP_ID, IOS_BUNDLE } from 'zolvery/platform';
import { es256 } from '../core/jwt';
import { ISSUER_MARK, LEAF_MARK } from './apple';

function der(tag: number, ...parts: Buffer[]) {
  const body = Buffer.concat(parts);
  const n = body.length;
  const size = n < 128 ? [n] : n < 256 ? [0x81, n] : [0x82, n >> 8, n & 0xff];
  return Buffer.concat([Buffer.from([tag, ...size]), body]);
}
const seq = (...p: Buffer[]) => der(0x30, ...p);
function oid(text: string) {
  const [a, b, ...rest] = text.split('.').map(Number);
  const out = [a * 40 + b];
  for (const part of rest) {
    const bytes = [part & 0x7f];
    for (let n = Math.floor(part / 128); n; n = Math.floor(n / 128))
      bytes.unshift(0x80 | (n & 0x7f));
    out.push(...bytes);
  }
  return der(6, Buffer.from(out));
}
const name = (cn: string) => seq(der(0x31, seq(oid('2.5.4.3'), der(0x0c, Buffer.from(cn)))));
const time = (ms: number) =>
  der(0x17, Buffer.from(`${new Date(ms).toISOString().replace(/\D/g, '').slice(2, 14)}Z`));
const ext = (id: string, value: Buffer) => seq(oid(id), der(4, value));
const ECDSA = seq(oid('1.2.840.10045.4.3.2'));
const DAY = 86_400_000;

interface Holder {
  cn: string;
  key: KeyObject;
  cert: Buffer;
}
function issue(
  cn: string,
  by: Holder | null,
  o: { ca?: boolean; mark?: string; from?: number; until?: number } = {},
): Holder {
  const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const now = Date.now();
  const tbs = seq(
    der(0xa0, der(2, Buffer.from([2]))),
    der(2, Buffer.from([1, ...randomBytes(8)])),
    ECDSA,
    name(by?.cn ?? cn),
    seq(time(o.from ?? now - 10 * DAY), time(o.until ?? now + 10 * DAY)),
    name(cn),
    publicKey.export({ format: 'der', type: 'spki' }),
    der(
      0xa3,
      seq(
        ext('2.5.29.19', o.ca ? seq(der(1, Buffer.from([0xff]))) : seq()),
        ...(o.mark ? [ext(o.mark, der(5))] : []),
      ),
    ),
  );
  const signature = sign('sha256', tbs, by?.key ?? privateKey);
  return { cn, key: privateKey, cert: seq(tbs, ECDSA, der(3, Buffer.from([0]), signature)) };
}

const b64 = (v: unknown) => Buffer.from(JSON.stringify(v)).toString('base64url');

/** Data in the shape of a JWS that nobody signed, which development servers accept. */
export const unsigned = (payload: object) => `${b64({ alg: 'ES256' })}.${b64(payload)}.dev`;

export function fakeAppStore(o: { leaf?: object; issuer?: object } = {}) {
  const root = issue('Root', null, { ca: true });
  const issuer = issue('Issuer', root, { ca: true, mark: ISSUER_MARK, ...o.issuer });
  const leaf = issue('Leaf', issuer, { mark: LEAF_MARK, ...o.leaf });
  const x5c = [leaf, issuer, root].map((h) => h.cert.toString('base64'));
  const signed = (payload: object, header: object = { alg: 'ES256', x5c }) =>
    es256(header, payload, leaf.key);
  return { root: root.cert, x5c, signed };
}

export const transaction = (id: string | undefined, environment = 'Production') => ({
  receiptType: environment,
  ...(environment === 'Production' ? { appAppleId: IOS_APP_ID } : {}),
  bundleId: IOS_BUNDLE,
  receiptCreationDate: Date.now(),
  originalPurchaseDate: Date.now() - DAY,
  ...(id ? { appTransactionId: id } : {}),
});

export const rescind = (
  inner: string,
  environment = 'Production',
  id: string = crypto.randomUUID(),
) => ({
  notificationType: 'RESCIND_CONSENT',
  notificationUUID: id,
  version: '2.0',
  signedDate: Date.now(),
  appData: {
    ...(environment === 'Production' ? { appAppleId: IOS_APP_ID } : {}),
    bundleId: IOS_BUNDLE,
    environment,
    signedAppTransactionInfo: inner,
  },
});
