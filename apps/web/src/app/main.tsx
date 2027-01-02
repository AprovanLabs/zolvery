import { Component, type ReactNode, StrictMode, useCallback, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import type { Session } from 'zolvery/platform';
import { api, askEarly, SessionContext, settleEarly, staffedBy, useLoad, useSession } from './api';
import { bridge } from './bridge';
import { crashed } from './crash';
import { entitle } from './entitlements';
import { feelPresses } from './motion';
import { attach, useNativeSession } from './native';
import { allowHurry, showContrast } from './prefer';
import { aliases, heard, routes, Slot, withheld } from './registry';
import { follow, match, usePath } from './router';
import { admits, PLATFORM } from './shell';
import { Button, dismiss, Load, Missing, Notice, Outside, Page } from './ui';
import './app.css';

function Crashed() {
  const { offline } = useSession();
  return (
    <Page narrow>
      <Notice
        title={offline ? 'This page needs a connection' : "This page didn't load"}
        action={<Button onClick={() => location.reload()}>Try again</Button>}
      >
        {offline ? 'Connect to the internet and try again.' : 'Reloading usually helps.'}
      </Notice>
    </Page>
  );
}

/** Keeps the app usable when a page fails, as when code loaded on demand is out of reach. */
class Boundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(error: unknown) {
    crashed(error);
  }
  render() {
    return this.state.failed ? <Crashed /> : this.props.children;
  }
}

const routeAt = (path: string) => routes.find((r) => match(r.path, path));

function Current() {
  const path = usePath();
  const session = useSession();
  useNativeSession(session, session.refresh);
  // Set before the page below asks for anything.
  if (PLATFORM) {
    const staff = admits('staff', session.actor);
    staffedBy(() =>
      !staff ? false : routeAt(location.pathname)?.webOnly === 'staff' ? 'page' : 'viewer',
    );
  }
  for (const r of routes) {
    const params = match(r.path, path);
    if (params && !admits(r.webOnly, session.actor)) break;
    if (params)
      return (
        <Boundary key={r.keep ?? path}>
          <r.component params={params} />
        </Boundary>
      );
  }
  if (routeAt(path) || withheld.some((p) => match(p, path)))
    return (
      <Page narrow>
        <Outside page />
      </Page>
    );
  return <Missing />;
}

function Root() {
  const first = useLoad('session', async () => {
    const s = await api<Session>('/session')
      .then(entitle)
      .catch((e) => {
        settleEarly(null);
        throw e;
      });
    settleEarly(!!s.offline);
    allowHurry(s.dev);
    heard(s);
    return s;
  });
  const [latest, setLatest] = useState<Session>();
  const initial = first.status === 'ready' ? first.data : undefined;
  const refresh = useCallback(
    () =>
      api<Session>('/session')
        .then(entitle)
        .then(
          // An open page remembers who was here, so losing the connection keeps unsaved work.
          (next) => {
            heard(next);
            setLatest((was = initial) =>
              next.offline && was ? { ...was, day: next.day, offline: true } : next,
            );
          },
          () => {},
        ),
    [initial],
  );
  useEffect(() => {
    addEventListener('focus', refresh);
    return () => removeEventListener('focus', refresh);
  }, [refresh]);
  return (
    <Load of={first}>
      {(s) => (
        <SessionContext.Provider value={{ ...(latest ?? s), refresh }}>
          <Current />
          <Slot name="app.overlay" props={{}} />
        </SessionContext.Provider>
      )}
    </Load>
  );
}

follow(aliases);
const opened = routeAt(location.pathname);
if (opened?.reads && admits(opened.webOnly, null))
  askEarly(opened.reads(match(opened.path, location.pathname)!));
if (bridge) attach(bridge, dismiss);
feelPresses();
showContrast();
const root = document.getElementById('root')!;
// Drops what the server prerendered for crawlers.
root.replaceChildren();
createRoot(root).render(
  <StrictMode>
    <Root />
  </StrictMode>,
);
