// Signed tokens, as push services, Apple, and Google ask for.
import { createPrivateKey, type KeyObject, sign } from 'node:crypto';

const b64 = (b: Uint8Array | string) => Buffer.from(b).toString('base64url');

function jwt(header: object, claims: object, key: KeyObject): string {
  const part = (o: object) => b64(JSON.stringify(o));
  const signed = `${part(header)}.${part(claims)}`;
  return `${signed}.${b64(sign('sha256', Buffer.from(signed), { key, dsaEncoding: 'ieee-p1363' }))}`;
}

/** A JSON Web Token signed with ES256. */
export const es256 = jwt;
/** A JSON Web Token signed with RS256. The key decides the algorithm. */
export const rs256 = jwt;

/** Reads Apple's ten-character team id. Empty means none. */
export function appleTeam(raw = ''): string | null {
  const id = raw.trim();
  if (id && !/^[A-Z0-9]{10}$/.test(id))
    throw new Error('APPLE_TEAM_ID is the ten-character team id from Apple');
  return id || null;
}

/** Reads the `.p8` key Apple issues: as PEM, with `\n` for line breaks, or its base64 alone. */
export function appleKey(raw: string, setting: string): KeyObject {
  const body = raw
    .replace(/\\n/g, '\n')
    .replace(/-----(BEGIN|END) PRIVATE KEY-----/g, '')
    .replace(/\s+/g, '');
  let key: KeyObject | undefined;
  try {
    key = createPrivateKey({ key: Buffer.from(body, 'base64'), format: 'der', type: 'pkcs8' });
  } catch {}
  if (key?.asymmetricKeyType !== 'ec' || key.asymmetricKeyDetails?.namedCurve !== 'prime256v1')
    throw new Error(`${setting} is not the .p8 key Apple issued`);
  return key;
}
