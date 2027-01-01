// Verifies what the App Store signs, following the checks of Apple's App Store
// Server Library with online checks off: a chain from Apple's root through
// certificates marked for App Store signing, valid when the data was signed.
import { type KeyObject, verify, X509Certificate } from 'node:crypto';
import { BUDGET } from '../core/config';
import { cache } from '../core/shared';

/** Apple Root CA - G3, from https://www.apple.com/certificateauthority/. */
export const APPLE_ROOT = `-----BEGIN CERTIFICATE-----
MIICQzCCAcmgAwIBAgIILcX8iNLFS5UwCgYIKoZIzj0EAwMwZzEbMBkGA1UEAwwS
QXBwbGUgUm9vdCBDQSAtIEczMSYwJAYDVQQLDB1BcHBsZSBDZXJ0aWZpY2F0aW9u
IEF1dGhvcml0eTETMBEGA1UECgwKQXBwbGUgSW5jLjELMAkGA1UEBhMCVVMwHhcN
MTQwNDMwMTgxOTA2WhcNMzkwNDMwMTgxOTA2WjBnMRswGQYDVQQDDBJBcHBsZSBS
b290IENBIC0gRzMxJjAkBgNVBAsMHUFwcGxlIENlcnRpZmljYXRpb24gQXV0aG9y
aXR5MRMwEQYDVQQKDApBcHBsZSBJbmMuMQswCQYDVQQGEwJVUzB2MBAGByqGSM49
AgEGBSuBBAAiA2IABJjpLz1AcqTtkyJygRMc3RCV8cWjTnHcFBbZDuWmBSp3ZHtf
TjjTuxxEtX/1H7YyYl3J6YRbTzBPEVoA/VhYDKX1DyxNB0cTddqXl5dvMVztK517
IDvYuVTZXpmkOlEKMaNCMEAwHQYDVR0OBBYEFLuw3qFYM4iapIqZ3r6966/ayySr
MA8GA1UdEwEB/wQFMAMBAf8wDgYDVR0PAQH/BAQDAgEGMAoGCCqGSM49BAMDA2gA
MGUCMQCD6cHEFl4aXTQY2e3v9GwOAEZLuN+yRhHFD/3meoyhpmvOwgPUnPWTxnS4
at+qIxUCMG1mihDK1A3UT82NQz60imOlM27jbdoXt2QfyFMm+YhidDkLF1vLUagM
6BgD56KyKA==
-----END CERTIFICATE-----`;

/** Extensions only App Store signing certificates and their issuers carry. */
export const LEAF_MARK = '1.2.840.113635.100.6.11.1';
export const ISSUER_MARK = '1.2.840.113635.100.6.2.1';

const SKEW_MS = 60_000;

/** Data that can't be trusted. The message names the check and holds no data. */
export class Unverified extends Error {}
function refuse(why: string): never {
  throw new Unverified(why);
}

type Fields = Record<string, any>;
const isFields = (v: unknown): v is Fields =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

// Just enough DER to list a certificate's extensions.
interface Der {
  tag: number;
  body: Buffer;
}
function children(buf: Buffer): Der[] {
  const out: Der[] = [];
  for (let at = 0; at < buf.length; ) {
    const tag = buf[at];
    let size = buf[at + 1];
    at += 2;
    if (size === undefined) refuse('certificate');
    if (size & 0x80) {
      const n = size & 0x7f;
      if (n < 1 || n > 3) refuse('certificate');
      size = buf.readUIntBE(at, n);
      at += n;
    }
    if (at + size > buf.length) refuse('certificate');
    out.push({ tag, body: buf.subarray(at, at + size) });
    at += size;
  }
  return out;
}
function oid(b: Buffer) {
  const parts = [Math.floor(b[0] / 40), b[0] % 40];
  let n = 0;
  for (const x of b.subarray(1)) {
    n = n * 128 + (x & 0x7f);
    if (!(x & 0x80)) {
      parts.push(n);
      n = 0;
    }
  }
  return parts.join('.');
}
function extensions(cert: X509Certificate): Set<string> {
  const [outer] = children(cert.raw);
  const [tbs] = children(outer.body);
  const wrapped = children(tbs.body).find((d) => d.tag === 0xa3);
  if (!wrapped) return new Set();
  const [list] = children(wrapped.body);
  return new Set(children(list.body).map((e) => oid(children(e.body)[0].body)));
}

export interface Trust {
  /** Root certificates the chain must end in. */
  roots: readonly (string | Buffer)[];
  bundle: string;
  appId: number;
  /** Accepts unsigned data in any environment. Development only. */
  unsigned?: boolean;
}

export interface Install {
  /** Null when the transaction names no install. */
  id: string | null;
  environment: string;
}

export interface Notice {
  id: string;
  type: string;
  environment: string;
  /** The install a `RESCIND_CONSENT` concerns. */
  rescinded?: string;
}

const SIGNED = ['Production', 'Sandbox'];
const LOCAL = ['Xcode', 'LocalTesting'];
const ID = /^[A-Za-z0-9._:-]{1,128}$/;
const isId = (v: unknown): v is string => typeof v === 'string' && ID.test(v);

function decode(part: string): Fields {
  const v = JSON.parse(Buffer.from(part, 'base64url').toString());
  return isFields(v) ? v : refuse('malformed');
}

export function appleVerifier({ roots, bundle, appId, unsigned = false }: Trust) {
  const anchors = roots.map((r) => new X509Certificate(r));
  const chains = cache<string, { key: KeyObject; from: number; until: number }>(
    BUDGET.consent.chains,
  );

  function chainOf(x5c: unknown) {
    if (!Array.isArray(x5c) || x5c.length !== 3 || !x5c.every((c) => typeof c === 'string'))
      refuse('chain');
    const name = `${x5c[0]},${x5c[1]}`;
    const known = chains.get(name);
    if (known) return known;
    const [leaf, issuer] = [x5c[0], x5c[1]].map(
      (c: string) => new X509Certificate(Buffer.from(c, 'base64')),
    );
    const issued = (c: X509Certificate, by: X509Certificate) =>
      c.checkIssued(by) && c.verify(by.publicKey);
    const root = anchors.find((r) => issued(issuer, r));
    if (!root || !issuer.ca || !issued(leaf, issuer)) refuse('chain');
    if (!extensions(leaf).has(LEAF_MARK) || !extensions(issuer).has(ISSUER_MARK)) refuse('purpose');
    const key = leaf.publicKey;
    if (key.asymmetricKeyType !== 'ec' || key.asymmetricKeyDetails?.namedCurve !== 'prime256v1')
      refuse('key');
    const all = [leaf, issuer, root];
    const made = {
      key,
      from: Math.max(...all.map((c) => Date.parse(c.validFrom))),
      until: Math.min(...all.map((c) => Date.parse(c.validTo))),
    };
    chains.set(name, made);
    return made;
  }

  function open(jws: unknown, dated: string): Fields {
    if (typeof jws !== 'string' || !/^[\w-]+\.[\w-]+\.[\w-]*$/.test(jws)) refuse('malformed');
    try {
      const [h, p, s] = jws.split('.');
      const payload = decode(p);
      if (unsigned) return payload;
      const header = decode(h);
      if (header.alg !== 'ES256') refuse('algorithm');
      const chain = chainOf(header.x5c);
      const signature = Buffer.from(s, 'base64url');
      const key = { key: chain.key, dsaEncoding: 'ieee-p1363' as const };
      if (signature.length !== 64 || !verify('sha256', Buffer.from(`${h}.${p}`), key, signature))
        refuse('signature');
      const at = payload[dated] ?? Date.now();
      if (typeof at !== 'number' || !(at >= chain.from - SKEW_MS && at <= chain.until + SKEW_MS))
        refuse('dates');
      return payload;
    } catch (e) {
      throw e instanceof Unverified ? e : new Unverified('malformed');
    }
  }

  /** Checks that data is for this app and returns its environment. */
  function ours(o: Fields, environment: unknown): string {
    if (typeof environment !== 'string') refuse('environment');
    if (!SIGNED.includes(environment) && !(unsigned && LOCAL.includes(environment)))
      refuse('environment');
    if (o.bundleId !== bundle) refuse('app');
    if (environment === 'Production' && !unsigned && o.appAppleId !== appId) refuse('app');
    return environment;
  }

  function install(jws: unknown): Install {
    const t = open(jws, 'receiptCreationDate');
    // An in-app purchase names the same install but is another kind of data.
    if (t.transactionId !== undefined || t.productId !== undefined) refuse('kind');
    const environment = ours(t, t.receiptType);
    if (t.appTransactionId !== undefined && !isId(t.appTransactionId)) refuse('install');
    return { id: t.appTransactionId ?? null, environment };
  }

  function notice(jws: unknown): Notice {
    const n = open(jws, 'signedDate');
    if (!isId(n.notificationUUID) || typeof n.notificationType !== 'string') refuse('malformed');
    const about = [n.appData, n.data, n.summary, n.externalPurchaseToken, n.unclaimInfo].find(
      isFields,
    );
    if (!about) refuse('malformed');
    const environment = ours(
      about,
      about === n.externalPurchaseToken
        ? String(about.externalPurchaseId).startsWith('SANDBOX')
          ? 'Sandbox'
          : 'Production'
        : about.environment,
    );
    const out: Notice = { id: n.notificationUUID, type: n.notificationType, environment };
    if (out.type !== 'RESCIND_CONSENT') return out;
    if (!isFields(n.appData)) refuse('malformed');
    const inner = install(n.appData.signedAppTransactionInfo);
    if (inner.environment !== environment) refuse('environment');
    if (!inner.id) refuse('install');
    return { ...out, rescinded: inner.id };
  }

  return { install, notice };
}
