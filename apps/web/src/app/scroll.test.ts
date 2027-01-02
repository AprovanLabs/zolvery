import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { restoreScroll } from './scroll';

let height = 800;
let asked: number[] = [];
const win = Object.assign(new EventTarget(), {
  innerHeight: 800,
  scrollY: 0,
  // Like WebKit, reports wherever it was asked to go.
  scrollTo: (_x: number, y: number) => {
    asked.push(y);
    win.scrollY = y;
  },
});

beforeEach(() => {
  vi.useFakeTimers();
  height = 800;
  asked = [];
  win.scrollY = 0;
  vi.stubGlobal('window', win);
  vi.stubGlobal('document', {
    documentElement: {
      get scrollHeight() {
        return height;
      },
    },
  });
  vi.stubGlobal('requestAnimationFrame', (fn: () => void) => setTimeout(fn, 16));
  vi.stubGlobal('cancelAnimationFrame', (id: number) => clearTimeout(id));
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it('waits until the page is tall enough to scroll back', () => {
  restoreScroll(600, true);
  vi.advanceTimersByTime(200);
  expect(asked).toEqual([]);
  height = 2000;
  vi.advanceTimersByTime(2000);
  expect(asked).toEqual([600]);
});

it('scrolls as far as it can once time runs out', () => {
  restoreScroll(600, true);
  height = 1000;
  vi.advanceTimersByTime(2000);
  expect(asked).toEqual([600]);
});

it('leaves the page alone once the player takes over', () => {
  restoreScroll(600, true);
  win.dispatchEvent(new Event('wheel'));
  height = 2000;
  vi.advanceTimersByTime(2000);
  expect(asked).toEqual([]);
});

it('tries at once in an ordinary browser', () => {
  restoreScroll(600);
  vi.advanceTimersByTime(20);
  expect(asked).toEqual([600]);
});
