import { defineFeature } from '../core/app';
import { MAIL } from './service';
import { senderOf, sesConfig, sesMail } from './ses';

export default defineFeature({
  name: 'mail',
  setup(app) {
    const { env, dev } = app.config;
    if (dev) {
      // Development never contacts SES.
      if (senderOf(env))
        app.services.provide(MAIL, {
          send: async ({ to, subject, text }) => console.log(`Email to ${to}: ${subject}\n${text}`),
        });
      return;
    }
    const ses = sesConfig(env);
    if (ses) app.services.provide(MAIL, sesMail(ses));
  },
});
