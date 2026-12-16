"use client";

import { useCallback, useRef, useState } from 'react';

/**
 * Saves edits one after another, so a slow save can't undo a later edit.
 *
 * `work` deals with its own errors and returns what is stored afterwards; `onSettled` gets the
 * last result once nothing else is waiting, so an answer never overwrites a newer edit on screen.
 */
export function useEditQueue() {
  const tail = useRef<Promise<void>>(Promise.resolve());
  const waiting = useRef(0);
  const [isSaving, setIsSaving] = useState(false);

  const enqueue = useCallback(<T,>(work: () => Promise<T>, onSettled: (result: T) => void) => {
    waiting.current += 1;
    setIsSaving(true);
    tail.current = tail.current.then(async () => {
      const result = await work();
      waiting.current -= 1;
      if (waiting.current > 0) return;
      setIsSaving(false);
      onSettled(result);
    });
  }, []);

  /** Resolves when every edit made so far is saved. */
  const settled = useCallback(() => tail.current, []);

  return { isSaving, enqueue, settled };
}
