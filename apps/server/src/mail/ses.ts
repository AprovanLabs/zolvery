// Email through Amazon SES, from the identity `auth/provision.ts --ses` prepares.
import { type AwsCredentials, awsCredentials, sha256, sign } from '../core/aws';
import { BUDGET } from '../core/config';
import { readCapped } from '../core/http';
import { isEmail } from '../privacy';
import type { Mail } from './service';

export interface SesConfig {
  from: string;
  region: string;
  credentials: AwsCredentials;
}

const REGION = /^[a-z]{2}(-[a-z]+)+-\d$/;

/** The address in a setting, or null when it is unset or isn't one. */
export function addressIn(name: string, raw = ''): string | null {
  const v = raw.trim();
  if (!v) return null;
  if (isEmail(v)) return v;
  console.warn(`${name} is ignored because it isn't an email address.`);
  return null;
}

/** The sender `ZOLVERY_MAIL_FROM` names, or null when email is off. */
export function senderOf(env: NodeJS.ProcessEnv): string | null {
  const from = addressIn('ZOLVERY_MAIL_FROM', env.ZOLVERY_MAIL_FROM);
  return from && `Zolvery <${from}>`;
}

/**
 * Reads the settings for email, or null when it is off. Email is optional, so
 * incomplete settings only warn. Moving to local storage can take the AWS key away.
 */
export function sesConfig(env: NodeJS.ProcessEnv): SesConfig | null {
  const from = senderOf(env);
  if (!from) return null;
  // The identity lives in the region of the user pool it was made for.
  const region = env.COGNITO_POOL_ID?.trim().split('_')[0] ?? '';
  if (!REGION.test(region)) {
    console.warn('Email is off. ZOLVERY_MAIL_FROM needs COGNITO_POOL_ID for its region.');
    return null;
  }
  let credentials: AwsCredentials | null = null;
  try {
    credentials = awsCredentials(env);
  } catch {
    // Half a key is no key.
  }
  if (!credentials) {
    console.warn(
      'Email is off. ZOLVERY_MAIL_FROM needs AWS_ACCESS_KEY_ID and AWS_SECRET_ACCESS_KEY.',
    );
    return null;
  }
  return { from, region, credentials };
}

const PATH = '/v2/email/outbound-emails';

export function sesMail({ from, region, credentials }: SesConfig, fetcher = fetch): Mail {
  const host = `email.${region}.amazonaws.com`;
  return {
    async send({ to, subject, text }) {
      const body = JSON.stringify({
        FromEmailAddress: from,
        Destination: { ToAddresses: [to] },
        Content: {
          Simple: {
            Subject: { Data: subject, Charset: 'UTF-8' },
            Body: { Text: { Data: text, Charset: 'UTF-8' } },
          },
        },
      });
      const headers = sign(
        {
          method: 'POST',
          path: PATH,
          query: '',
          headers: { host, 'content-type': 'application/json' },
          payload: sha256(body),
        },
        credentials,
        region,
        'ses',
      );
      const res = await fetcher(`https://${host}${PATH}`, {
        method: 'POST',
        headers,
        body,
        redirect: 'error',
        signal: AbortSignal.timeout(BUDGET.mail.callMs),
      });
      const answer = await readCapped(res, BUDGET.mail.answerBytes).catch(() => '');
      if (res.ok) return;
      let why = '';
      try {
        const o = JSON.parse(answer);
        why = String(o.message ?? o.Message ?? '');
      } catch {
        // Not every refusal is JSON.
      }
      const kind = res.headers.get('x-amzn-errortype')?.split(':')[0] ?? '';
      throw new Error(`SES refused an email (${res.status} ${kind}) ${why}`.trim());
    },
  };
}
