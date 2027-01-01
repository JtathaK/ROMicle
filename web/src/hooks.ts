import { useEffect, useRef, useState } from 'react';

/** useState that is remembered in this browser */
export function useStored<T>(key: string, fallback: T): [T, (value: T) => void] {
  const storageKey = `romicle.${key}`;
  const [value, setValue] = useState<T>(() => {
    try {
      const raw = localStorage.getItem(storageKey);
      return raw === null ? fallback : (JSON.parse(raw) as T);
    } catch {
      return fallback;
    }
  });
  const set = (next: T) => {
    setValue(next);
    try {
      localStorage.setItem(storageKey, JSON.stringify(next));
    } catch {
      /* storage unavailable — keep it for this visit only */
    }
  };
  return [value, set];
}

/** Calls the handler for plain key presses that aren't typed into a field or a dialog. */
export function useHotkeys(handler: (key: string, event: KeyboardEvent) => void) {
  const latest = useRef(handler);
  latest.current = handler;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented) return;
      if ((e.target as HTMLElement).closest?.('input, select, textarea')) return;
      if (document.querySelector('.modal-overlay, .game-page')) return;
      latest.current(e.key, e);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);
}

/** Press "/" to focus the returned input. */
export function useSlashFocus() {
  const ref = useRef<HTMLInputElement>(null);
  useHotkeys((key, e) => {
    if (key !== '/') return;
    e.preventDefault();
    ref.current?.focus();
    ref.current?.select();
  });
  return ref;
}

/** Press Escape to close something. */
export function useEscape(onEscape: () => void, active = true) {
  const latest = useRef(onEscape);
  latest.current = onEscape;
  useEffect(() => {
    if (!active) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && latest.current();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [active]);
}

/**
 * Runs now, then repeatedly while the browser tab is visible. Failures are
 * ignored (the next run retries). Restarts when `key` changes.
 */
export function usePoll(run: () => Promise<unknown>, ms: number, key?: unknown) {
  const latest = useRef(run);
  latest.current = run;
  useEffect(() => {
    const tick = () => {
      if (!document.hidden) latest.current().catch(() => {});
    };
    tick();
    const timer = setInterval(tick, ms);
    document.addEventListener('visibilitychange', tick);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', tick);
    };
  }, [ms, key]);
}
