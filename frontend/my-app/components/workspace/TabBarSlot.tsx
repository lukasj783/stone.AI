"use client";

import { createContext, useContext, useSyncExternalStore, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

/** The element at the right end of the workspace tab bar, once it is on the page. */
export const TabBarSlotContext = createContext<HTMLElement | null>(null);

const noSubscription = () => () => {};

/**
 * Puts `children` at the right end of the workspace tab bar, on the same row as the tool
 * tabs. Renders nothing until the tab bar is on the page, or outside a workspace.
 *
 * It also waits for its own hydration: a lazily loaded panel hydrates after the tab bar has
 * already mounted, and filling the slot in that first pass would not match the server's HTML.
 */
export function TabBarPortal({ children }: { children: ReactNode }) {
  const slot = useContext(TabBarSlotContext);
  const hydrated = useSyncExternalStore(noSubscription, () => true, () => false);
  return slot && hydrated ? createPortal(children, slot) : null;
}
