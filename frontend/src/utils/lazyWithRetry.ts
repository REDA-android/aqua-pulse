import React from 'react';

const RELOAD_GUARD_KEY = 'orbis_module_reload_ts';
const RELOAD_COOLDOWN_MS = 10_000;

export function isModuleImportError(err: unknown): boolean {
  const msg =
    err instanceof Error
      ? err.message
      : typeof err === 'string'
      ? err
      : '';
  return (
    /importing a module script failed/i.test(msg) ||
    /failed to fetch dynamically imported module/i.test(msg) ||
    /error loading dynamically imported module/i.test(msg) ||
    /loading chunk .* failed/i.test(msg)
  );
}

/**
 * Triggers a single guarded page reload if a dynamic ES module fails due to
 * a stale chunk hash after a server restart or deployment (common in Safari/WebKit).
 * Returns true if a reload was initiated.
 */
export function attemptGuardedModuleReload(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const last = Number(window.sessionStorage.getItem(RELOAD_GUARD_KEY) || '0');
    const now = Date.now();
    if (Number.isFinite(last) && now - last < RELOAD_COOLDOWN_MS) {
      return false;
    }
    window.sessionStorage.setItem(RELOAD_GUARD_KEY, String(now));
    window.location.reload();
    return true;
  } catch {
    return false;
  }
}

/**
 * Resilient React.lazy wrapper that retries transient dynamic import errors
 * and safely refreshes once if Safari/Chrome encounters a stale Vite chunk hash.
 */
export function lazyWithRetry<T extends React.ComponentType<any>>(
  loader: () => Promise<{ default: T }>
): React.LazyExoticComponent<T> {
  return React.lazy(async () => {
    try {
      return await loader();
    } catch (firstErr) {
      if (!isModuleImportError(firstErr)) {
        throw firstErr;
      }
      await new Promise((resolve) => window.setTimeout(resolve, 250));
      try {
        return await loader();
      } catch (secondErr) {
        if (isModuleImportError(secondErr) && attemptGuardedModuleReload()) {
          // Keep Suspense fallback visible while the browser reloads fresh chunks
          return new Promise<{ default: T }>(() => {});
        }
        throw secondErr;
      }
    }
  });
}
