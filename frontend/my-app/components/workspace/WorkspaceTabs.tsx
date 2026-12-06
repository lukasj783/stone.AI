"use client";
import React, { useEffect, useId, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { ChevronDown } from 'lucide-react';
import CreditsBox from './CreditsBox';
import { activeTabIndex, type Tab } from '@/lib/workspace/tabs';

const TAB_BASE =
  'flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-sm font-bold whitespace-nowrap border transition-colors outline-none focus-visible:ring-2 focus-visible:ring-zinc-600';
const TAB_ACTIVE = 'bg-zinc-900 text-white border-zinc-800';
const TAB_IDLE = 'text-zinc-500 border-transparent hover:text-zinc-300 hover:bg-zinc-900/40';

/**
 * A workspace's tab bar: one tab per group, a dropdown for a group of several
 * tools, and the credits box at the right end. Each tool is still its own
 * page, so tabs are links (aria-current marks the open one), not a tablist.
 */
export default function WorkspaceTabs({ label, tabs }: { label: string; tabs: readonly Tab[] }) {
  const pathname = usePathname();
  const active = activeTabIndex(tabs, pathname);

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-900 pb-3">
      <nav aria-label={label}>
        <ul className="flex flex-wrap items-center gap-1">
          {tabs.map((tab, i) => (
            <li key={tab.label}>
              {tab.items.length === 1 ? (
                <Link
                  href={tab.items[0].href}
                  aria-current={pathname === tab.items[0].href ? 'page' : undefined}
                  className={`${TAB_BASE} ${i === active ? TAB_ACTIVE : TAB_IDLE}`}
                >
                  {tab.label}
                </Link>
              ) : (
                <TabDropdown tab={tab} active={i === active} pathname={pathname} />
              )}
            </li>
          ))}
        </ul>
      </nav>
      <CreditsBox />
    </div>
  );
}

function TabDropdown({ tab, active, pathname }: { tab: Tab; active: boolean; pathname: string }) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuId = useId();
  const current = tab.items.find((item) => item.href === pathname);

  // While open: a click outside closes it; Escape closes it and returns focus to the button.
  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setOpen(false);
      buttonRef.current?.focus();
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  return (
    <div
      ref={rootRef}
      className="relative"
      // Tabbing out of the menu closes it.
      onBlur={(e) => {
        if (!rootRef.current?.contains(e.relatedTarget as Node | null)) setOpen(false);
      }}
    >
      <button
        ref={buttonRef}
        type="button"
        aria-expanded={open}
        aria-controls={menuId}
        onClick={() => setOpen((o) => !o)}
        className={`${TAB_BASE} ${active ? TAB_ACTIVE : TAB_IDLE}`}
      >
        {tab.label}
        {current && <span className="font-medium text-zinc-400">· {current.label}</span>}
        <ChevronDown size={14} aria-hidden className={`transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>

      {open && (
        <ul
          id={menuId}
          className="absolute left-0 top-full z-50 mt-2 min-w-52 rounded-xl border border-zinc-800 bg-zinc-950 p-1 shadow-xl shadow-black/50"
        >
          {tab.items.map((item) => {
            const isCurrent = item.href === pathname;
            return (
              <li key={item.href}>
                <Link
                  href={item.href}
                  aria-current={isCurrent ? 'page' : undefined}
                  onClick={() => setOpen(false)}
                  className={`block rounded-lg px-3 py-2 text-sm font-bold outline-none transition-colors focus-visible:ring-2 focus-visible:ring-zinc-600 ${
                    isCurrent ? 'bg-zinc-900 text-white' : 'text-zinc-400 hover:bg-zinc-900/60 hover:text-white'
                  }`}
                >
                  {item.label}
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
