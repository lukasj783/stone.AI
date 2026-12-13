"use client";

import { createContext, useContext, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

/** The element at the right end of the workspace tab bar, once it is on the page. */
export const TabBarSlotContext = createContext<HTMLElement | null>(null);

/**
 * Puts `children` at the right end of the workspace tab bar, on the same row as the tool
 * tabs. Renders nothing until the tab bar is on the page, or outside a workspace.
 */
export function TabBarPortal({ children }: { children: ReactNode }) {
  const slot = useContext(TabBarSlotContext);
  return slot ? createPortal(children, slot) : null;
}
