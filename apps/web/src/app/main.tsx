import { Component, type ReactNode, StrictMode, useCallback, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import type { Session } from 'zolvery/platform';
import { api, SessionContext, useLoad, useSession } from './api';
import { routes, Slot } from './registry';
import { match, usePath } from './router';
import { Button, ButtonLink, Load, Notice, Page } from './ui';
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
  render() {
    return this.state.failed ? <Crashed /> : this.props.children;
  }
}

function Current() {
  const path = usePath();
  for (const r of routes) {
    const params = match(r.path, path);
    if (params)
      return (
        <Boundary key={path}>
          <r.component params={params} />
        </Boundary>
      );
  }
  return (
    <Page narrow>
      <Notice title="Nothing here" action={<ButtonLink to="/">See all games</ButtonLink>}>
        That page doesn't exist.
      </Notice>
    </Page>
  );
}

function Root() {
  const first = useLoad('session', () => api<Session>('/session'));
  const [latest, setLatest] = useState<Session>();
  const initial = first.status === 'ready' ? first.data : undefined;
  const refresh = useCallback(
    () =>
      api<Session>('/session').then(
        // An open page remembers who was here, so losing the connection keeps unsaved work.
        (next) =>
          setLatest((was = initial) =>
            next.offline && was ? { ...was, day: next.day, offline: true } : next,
          ),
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

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Root />
  </StrictMode>,
);
