import { type ComponentType, lazy, type ReactNode, Suspense } from 'react';

/** Loads a component on first use, so it stays out of the main bundle. */
export function later<P extends object>(
  load: () => Promise<ComponentType<P>>,
  fallback: ReactNode = null,
) {
  const C = lazy<ComponentType<P>>(() => load().then((c) => ({ default: c })));
  return (props: P) => (
    <Suspense fallback={fallback}>
      <C {...props} />
    </Suspense>
  );
}
