// Array methods whose callbacks are async. Each runs one callback at a time, in order,
// which keeps queries inside a transaction ordered and bounds work outside one.

type Fn<T, R> = (item: T, i: number) => R | Promise<R>;

export async function map<T, R>(items: Iterable<T>, fn: Fn<T, R>): Promise<R[]> {
  const out: R[] = [];
  for (const x of items) out.push(await fn(x, out.length));
  return out;
}

export async function forEach<T>(items: Iterable<T>, fn: Fn<T, unknown>): Promise<void> {
  let i = 0;
  for (const x of items) await fn(x, i++);
}

export async function filter<T>(items: Iterable<T>, fn: Fn<T, unknown>): Promise<T[]> {
  const out: T[] = [];
  let i = 0;
  for (const x of items) if (await fn(x, i++)) out.push(x);
  return out;
}

export async function flatMap<T, R>(items: Iterable<T>, fn: Fn<T, R | readonly R[]>): Promise<R[]> {
  const out: R[] = [];
  let i = 0;
  for (const x of items) out.push(...([await fn(x, i++)].flat() as R[]));
  return out;
}

export async function findIndex<T>(items: Iterable<T>, fn: Fn<T, unknown>): Promise<number> {
  let i = 0;
  for (const x of items) {
    if (await fn(x, i)) return i;
    i++;
  }
  return -1;
}

export async function find<T>(items: Iterable<T>, fn: Fn<T, unknown>): Promise<T | undefined> {
  let i = 0;
  for (const x of items) if (await fn(x, i++)) return x;
  return undefined;
}

export async function some<T>(items: Iterable<T>, fn: Fn<T, unknown>): Promise<boolean> {
  return (await findIndex(items, fn)) >= 0;
}

export async function every<T>(items: Iterable<T>, fn: Fn<T, unknown>): Promise<boolean> {
  return (await findIndex(items, async (x, i) => !(await fn(x, i)))) < 0;
}

export async function reduce<T, R>(
  items: Iterable<T>,
  fn: (acc: R, item: T, i: number) => R | Promise<R>,
  start: R,
): Promise<R> {
  let acc = start;
  let i = 0;
  for (const x of items) acc = await fn(acc, x, i++);
  return acc;
}

export const from = <T, R>(items: ArrayLike<T>, fn: Fn<T, R>) => map(Array.from(items), fn);

/** Runs `fn` in the background and logs a failure. */
export const background =
  <A extends unknown[]>(fn: (...args: A) => unknown) =>
  (...args: A): void => {
    Promise.resolve()
      .then(() => fn(...args))
      .catch((e) => console.error(e));
  };
