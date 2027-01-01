// Puts the text of a few pages in the HTML the server sends, for crawlers that run no scripts.
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import {
  PRERENDERED_FILE,
  type PrerenderedPages,
  type PrivacyContact,
  prerenderedPage,
  type Session,
} from 'zolvery/platform';
import { defineFeature } from '../core/app';
import { escapeHtml } from '../core/static';

const ROOT = '<div id="root"></div>';

/** Hidden until the app replaces it, so nothing flashes or moves. */
export const withPage = (html: string, page: string) =>
  html.replace(ROOT, () => `<div id="root"><div style="display:none">${page}</div></div>`);

export default defineFeature({
  name: 'prerender',
  async setup(app) {
    // Development serves the app through Vite and builds no pages.
    const text = await readFile(join(app.config.distDir, PRERENDERED_FILE), 'utf8').catch((e) => {
      if (e.code === 'ENOENT') return null;
      throw e;
    });
    if (text === null) return;
    const built: PrerenderedPages = JSON.parse(text);
    app.dress((url, read) => async (html) => {
      const path = url.pathname.replace(/(.)\/+$/, '$1');
      if (!Object.hasOwn(built.pages, path)) return { html };
      try {
        const [{ actor, signIn, providers }, privacy] = await Promise.all([
          read<Session>('/api/session'),
          read<PrivacyContact>('/api/privacy'),
        ]);
        const page = prerenderedPage(
          built,
          path,
          { actor, signIn, providers, privacy },
          escapeHtml,
        );
        return { html: page ? withPage(html, page) : html };
      } catch (e) {
        // The app still draws the page.
        console.error(e);
        return { html };
      }
    });
  },
});
