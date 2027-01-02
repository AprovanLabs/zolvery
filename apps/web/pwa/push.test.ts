import { expect, it } from 'vitest';
import { alertPath, pathOf, shown, windowFor } from './push';

const o = 'https://z.test';

it('shows a declarative message', () => {
  const n = shown(
    {
      web_push: 8030,
      app_badge: 3,
      notification: {
        title: 'Your turn',
        body: 'Ada moved',
        navigate: `${o}/table/t?turn=a.1`,
        tag: 'table-t',
        image: `${o}/preview/table/t/a.1.png`,
      },
    },
    o,
  );
  expect(n).toMatchObject({
    title: 'Your turn',
    count: 3,
    options: {
      body: 'Ada moved',
      tag: 'table-t',
      renotify: true,
      image: '/preview/table/t/a.1.png',
      data: { path: '/table/t?turn=a.1' },
    },
  });
});

it('always shows something and stays on this site', () => {
  expect(shown(null, o)).toMatchObject({ title: 'Zolvery', path: '/', count: null });
  expect(shown({ notification: { app_badge: 0 } }, o).count).toBe(0);
  expect(pathOf('https://evil.test/x', o)).toBe('/x');
  expect(pathOf('https://z.test//evil.test', o)).toBe('/');
  expect(pathOf('http://[', o)).toBe('/');
});

it('reuses a window on the same table or at home', () => {
  const home = { url: `${o}/` };
  const there = { url: `${o}/table/t` };
  const other = { url: `${o}/play/chess` };
  expect(windowFor([home, there], '/table/t?turn=1')).toEqual({ client: there, move: false });
  expect(windowFor([other, home], '/table/t')).toEqual({ client: home, move: true });
  expect(windowFor([other], '/table/t').client).toBeUndefined();
});

it('marks a new window as opened by a notification', () => {
  expect(alertPath('/table/t?turn=a.1')).toBe('/table/t?turn=a.1&shell=alert');
  expect(alertPath('/')).toBe('/?shell=alert');
  const navigate = `${o}/table/t?turn=a.1&shell=alert`;
  expect(shown({ notification: { navigate } }, o).path).toBe('/table/t?turn=a.1');
});

it('keeps pages only the website offers unmarked', () => {
  const n = shown({ web_only: true, notification: { navigate: `${o}/friends` } }, o);
  expect(n.options.data).toEqual({ path: '/friends', web: true });
  expect(alertPath('/friends', false)).toBe('/friends');
});
