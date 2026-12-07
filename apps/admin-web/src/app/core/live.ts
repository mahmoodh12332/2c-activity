import { DestroyRef, NgZone, inject, signal } from '@angular/core';
import { doc, onSnapshot, type Query } from 'firebase/firestore';
import { db } from './firebase';

/**
 * A Firestore query kept live in signals. Create it in a component field
 * (injection context); call watch() whenever the query changes. Unsubscribes
 * on change and when the component is destroyed.
 */
export function liveQuery<T>() {
  const zone = inject(NgZone);
  const rows = signal<T[]>([]);
  const loading = signal(true);
  const error = signal<string | null>(null);
  let unsub: (() => void) | null = null;

  const stop = () => {
    unsub?.();
    unsub = null;
  };
  inject(DestroyRef).onDestroy(stop);

  return {
    rows,
    loading,
    error,
    watch(q: Query | null) {
      stop();
      if (!q) {
        rows.set([]);
        loading.set(false);
        return;
      }
      // Clear immediately so rows from the previous query never show under the new one.
      rows.set([]);
      error.set(null);
      loading.set(true);
      unsub = onSnapshot(
        q,
        (snap) =>
          zone.run(() => {
            rows.set(snap.docs.map((d) => ({ id: d.id, ...d.data() }) as T));
            loading.set(false);
            error.set(null);
          }),
        (err) =>
          zone.run(() => {
            console.error(err);
            error.set(err.message);
            loading.set(false);
          }),
      );
    },
  };
}

/** One Firestore document kept live in a signal. */
export function liveDoc<T>() {
  const zone = inject(NgZone);
  const value = signal<T | null>(null);
  const loaded = signal(false);
  let unsub: (() => void) | null = null;
  inject(DestroyRef).onDestroy(() => unsub?.());

  return {
    value,
    loaded,
    watch(path: string, ...segments: string[]) {
      unsub?.();
      unsub = onSnapshot(doc(db, path, ...segments), (s) =>
        zone.run(() => {
          value.set(s.exists() ? ({ id: s.id, ...s.data() } as T) : null);
          loaded.set(true);
        }),
      );
    },
  };
}
