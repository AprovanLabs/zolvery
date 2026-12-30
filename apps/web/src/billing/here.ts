import { SHELL_PARAM } from 'zolvery/platform';
import { installed } from '../../pwa/client';
import { marked, recall, remember } from '../app/memory';
import { shellOf } from './shell';

const opened = new URL(location.href);
/** Read once, before anything rewrites the address. */
export const SHELL = shellOf({
  url: opened,
  referrer: document.referrer,
  agent: navigator.userAgent,
  framed: window.top !== window,
  installed: installed(),
  remember: (now) => marked('shell', now),
  known(now) {
    if (now) remember('shell', true);
    return now || recall('shell') === true;
  },
});
// Keeps the mark out of links players share.
if (opened.searchParams.has(SHELL_PARAM) && marked('shell', false)) {
  opened.searchParams.delete(SHELL_PARAM);
  history.replaceState(history.state, '', opened);
}
