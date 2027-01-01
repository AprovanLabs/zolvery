import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { jobsIn, workersFor } from './ci';

it('finds the jobs it runs itself in the workflow', () => {
  const jobs = jobsIn(readFileSync('.github/workflows/check.yml', 'utf8'));
  const steps = (id: string) => jobs.find((j) => j.id === id)?.steps;
  expect(steps('unit')).toEqual(['pnpm check']);
  expect(steps('container')).toEqual(['deploy/smoke.sh']);
  expect(steps('e2e')).toBeDefined();
  const pg = jobs.find((j) => j.id === 'postgres');
  expect(pg).toMatchObject({ steps: ['pnpm test:pg'], services: true, unclear: false });
});

it('reads other jobs and marks those it cannot', () => {
  const [db, odd] = jobsIn(`on:
  push:
jobs:
  db:
    services:
      pg:
        image: postgres
    steps:
      - uses: actions/checkout@v5
      - run: pnpm install --frozen-lockfile
      - run: pnpm test:db
        env:
          DB_URL: pg://localhost/x
      - run: echo done
  odd:
    steps:
      - run: |
          echo a
`);
  expect(db).toEqual({
    id: 'db',
    steps: ['pnpm test:db', 'echo done'],
    env: { DB_URL: 'pg://localhost/x' },
    services: true,
    unclear: false,
  });
  expect(odd.unclear).toBe(true);
});

it('bounds the number of workers', () => {
  expect([1, 4, 64].map(workersFor)).toEqual([4, 8, 16]);
});
