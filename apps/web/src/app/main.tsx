import { StrictMode, useCallback, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import type { Session } from 'zolvery/platform';
import { api, SessionContext, useLoad } from './api';
import { routes } from './registry';
import { match, usePath } from './router';
import { ButtonLink, Load, Notice, Page } from './ui';
import './app.css';

function Current() {
  const path = usePath();
  for (const r of routes) {
    const params = match(r.path, path);
    if (params) return <r.component key={path} params={params} />;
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
  const refresh = useCallback(() => api<Session>('/session').then(setLatest, () => {}), []);
  useEffect(() => {
    addEventListener('focus', refresh);
    return () => removeEventListener('focus', refresh);
  }, [refresh]);
  return (
    <Load of={first}>
      {(s) => (
        <SessionContext.Provider value={{ ...(latest ?? s), refresh }}>
          <Current />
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
