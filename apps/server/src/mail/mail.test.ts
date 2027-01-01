import { expect, it, vi } from 'vitest';
import { testServer } from '../core/testing';
import mail from '.';
import { MAIL } from './service';
import { sesConfig, sesMail } from './ses';

const env = {
  ZOLVERY_MAIL_FROM: 'no-reply@example.com',
  COGNITO_POOL_ID: 'us-east-2_AbC123',
  AWS_ACCESS_KEY_ID: 'AKIDEXAMPLE',
  AWS_SECRET_ACCESS_KEY: 'secret',
};
const email = { to: 'help@example.com', subject: 'Hello', text: 'Body' };

it('is off without a sender', () => {
  expect(sesConfig({})).toBeNull();
  expect(sesConfig({ ...env, ZOLVERY_MAIL_FROM: ' ' })).toBeNull();
  expect(sesConfig(env)).toMatchObject({
    from: 'Zolvery <no-reply@example.com>',
    region: 'us-east-2',
  });
});

it('warns and stays off when settings are incomplete', () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  const cases: [NodeJS.ProcessEnv, string][] = [
    [{ ZOLVERY_MAIL_FROM: 'https://example.com' }, 'ZOLVERY_MAIL_FROM'],
    [{ COGNITO_POOL_ID: '' }, 'COGNITO_POOL_ID'],
    [{ COGNITO_POOL_ID: 'evil.test/x_1' }, 'COGNITO_POOL_ID'],
    [{ AWS_ACCESS_KEY_ID: '', AWS_SECRET_ACCESS_KEY: '' }, 'AWS_ACCESS_KEY_ID'],
    [{ AWS_SECRET_ACCESS_KEY: '' }, 'AWS_SECRET_ACCESS_KEY'],
  ];
  for (const [change, name] of cases) {
    expect(sesConfig({ ...env, ...change })).toBeNull();
    expect(warn).toHaveBeenLastCalledWith(expect.stringContaining(name));
  }
  warn.mockRestore();
});

it('starts without AWS credentials outside development', async () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  const live = (settings: NodeJS.ProcessEnv) =>
    testServer([
      {
        ...mail,
        setup: (app: Parameters<typeof mail.setup>[0]) =>
          mail.setup({ ...app, config: { ...app.config, dev: false, env: settings } }),
      },
    ]);
  const on = await live(env);
  expect(on.app.services.find(MAIL)).toBeDefined();
  await on.close();
  const off = await live({ ...env, AWS_ACCESS_KEY_ID: '', AWS_SECRET_ACCESS_KEY: '' });
  expect(off.app.services.find(MAIL)).toBeUndefined();
  expect(warn).toHaveBeenCalledWith(expect.stringContaining('Email is off'));
  await off.close();
  warn.mockRestore();
});

it('sends a signed request to SES', async () => {
  const fetcher = vi.fn(async (..._: Parameters<typeof fetch>) =>
    Response.json({ MessageId: '1' }),
  );
  await sesMail(sesConfig(env)!, fetcher).send(email);
  const [url, init] = fetcher.mock.calls[0];
  expect(url).toBe('https://email.us-east-2.amazonaws.com/v2/email/outbound-emails');
  const headers = init!.headers as Record<string, string>;
  expect(headers.authorization).toMatch(
    /Credential=AKIDEXAMPLE\/\d{8}\/us-east-2\/ses\/aws4_request, SignedHeaders=content-type;host;x-amz-date/,
  );
  expect(JSON.parse(init!.body as string)).toEqual({
    FromEmailAddress: 'Zolvery <no-reply@example.com>',
    Destination: { ToAddresses: ['help@example.com'] },
    Content: {
      Simple: {
        Subject: { Data: 'Hello', Charset: 'UTF-8' },
        Body: { Text: { Data: 'Body', Charset: 'UTF-8' } },
      },
    },
  });
});

it('throws when SES refuses', async () => {
  const refuse = async () =>
    Response.json(
      { message: 'Not allowed' },
      { status: 403, headers: { 'x-amzn-errortype': 'AccessDeniedException:http://x' } },
    );
  await expect(sesMail(sesConfig(env)!, refuse).send(email)).rejects.toThrow(
    'SES refused an email (403 AccessDeniedException) Not allowed',
  );
  const down = async () => new Response('down', { status: 502 });
  await expect(sesMail(sesConfig(env)!, down).send(email)).rejects.toThrow('502');
});

it('offers mail only when configured and only logs in development', async () => {
  const off = await testServer([mail]);
  expect(off.app.services.find(MAIL)).toBeUndefined();
  await off.close();
  const log = vi.spyOn(console, 'log').mockImplementation(() => {});
  const on = await testServer([mail], { env: { ZOLVERY_MAIL_FROM: env.ZOLVERY_MAIL_FROM } });
  await on.app.services.get(MAIL).send(email);
  expect(log).toHaveBeenCalledWith('Email to help@example.com: Hello\nBody');
  log.mockRestore();
  await on.close();
});
