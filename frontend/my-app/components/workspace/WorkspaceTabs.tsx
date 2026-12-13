"use client";
import React, { useEffect, useId, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { ChevronDown } from 'lucide-react';
import { activeTabIndex, type Tab, type TabItem } from '@/lib/workspace/tabs';
import type { ToolGuide } from '@/lib/workspace/tool-guides';
import { popoverPlacement } from '@/lib/workspace/popover-position';
import ToolGuideCard, { GUIDE_ICONS } from './ToolGuideCard';

const TAB_BASE =
  'flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-sm font-bold whitespace-nowrap border transition-colors outline-none focus-visible:ring-2 focus-visible:ring-zinc-600';
const TAB_ACTIVE = 'bg-zinc-900 text-white border-zinc-800';
const TAB_IDLE = 'text-zinc-500 border-transparent hover:text-zinc-300 hover:bg-zinc-900/40';

/** Guides keyed by the address a tab links to. */
type Guides = Readonly<Record<string, ToolGuide>>;

const OPEN_DELAY_MS = 300;
/** Width of the Edit menu when it shows a card per tool (Tailwind's w-md). */
const GUIDED_MENU_WIDTH = 448;
const CLOSE_DELAY_MS = 150;

/**
 * A workspace's tab bar: one tab per group, and a dropdown for a group of
 * several tools. Credits live in the top nav, not here. Each tool is still its
 * own page, so tabs are links (aria-current marks the open one), not a tablist.
 * With `guides`, tabs show their tool's icon and a guide card on hover or keyboard focus.
 */
export default function WorkspaceTabs({ label, tabs, guides, slotRef }: {
  label: string;
  tabs: readonly Tab[];
  guides?: Guides;
  /** Receives the element at the right end of the bar, where the open tool can add its own controls. */
  slotRef?: (element: HTMLElement | null) => void;
}) {
  const pathname = usePathname();
  const active = activeTabIndex(tabs, pathname);

  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-zinc-900 pb-3">
      <nav aria-label={label} className="min-w-0">
        <ul className="flex flex-wrap items-center gap-1">
          {tabs.map((tab, i) => {
            const guide = tab.items.length === 1 ? guides?.[tab.items[0].href] : undefined;
            return (
              <li key={tab.label}>
                {tab.items.length > 1 ? (
                  <TabDropdown tab={tab} active={i === active} pathname={pathname} guides={guides} />
                ) : guide ? (
                  <GuidedTab tab={tab} item={tab.items[0]} guide={guide} active={i === active} pathname={pathname} />
                ) : (
                  <Link
                    href={tab.items[0].href}
                    aria-current={pathname === tab.items[0].href ? 'page' : undefined}
                    className={`${TAB_BASE} ${i === active ? TAB_ACTIVE : TAB_IDLE}`}
                  >
                    {tab.label}
                  </Link>
                )}
              </li>
            );
          })}
        </ul>
      </nav>
      {slotRef && <div ref={slotRef} className="ml-auto flex items-center empty:hidden" />}
    </div>
  );
}

/**
 * A single tab with its tool's guide card. The card is a tooltip: it opens after a
 * short pause on hover or at once on keyboard focus, stays open while the pointer is
 * on it, and closes on Escape, blur or leaving. Without hover (touch) it never opens.
 */
function GuidedTab({ tab, item, guide, active, pathname }: {
  tab: Tab;
  item: TabItem;
  guide: ToolGuide;
  active: boolean;
  pathname: string;
}) {
  const [open, setOpen] = useState(false);
  const [alignRight, setAlignRight] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const timer = useRef<number | undefined>(undefined);
  const cardId = useId();
  const Icon = GUIDE_ICONS[guide.icon];

  const clearTimer = () => window.clearTimeout(timer.current);
  const show = () => {
    clearTimer();
    const box = rootRef.current?.getBoundingClientRect();
    // Keep the card on screen: tabs past the middle open it towards the left.
    setAlignRight(Boolean(box && box.left + box.width / 2 > window.innerWidth / 2));
    setOpen(true);
  };
  const hide = () => {
    clearTimer();
    setOpen(false);
  };

  useEffect(() => () => window.clearTimeout(timer.current), []);

  // Escape closes the card wherever focus is, as a tooltip should.
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      window.clearTimeout(timer.current);
      setOpen(false);
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [open]);

  return (
    <div
      ref={rootRef}
      className="relative"
      onPointerEnter={(e) => {
        if (e.pointerType !== 'mouse' || !window.matchMedia('(hover: hover)').matches) return;
        clearTimer();
        timer.current = window.setTimeout(show, OPEN_DELAY_MS);
      }}
      onPointerLeave={() => {
        clearTimer();
        timer.current = window.setTimeout(() => setOpen(false), CLOSE_DELAY_MS);
      }}
    >
      <Link
        href={item.href}
        aria-current={pathname === item.href ? 'page' : undefined}
        aria-describedby={open ? cardId : undefined}
        onFocus={(e) => {
          if (e.currentTarget.matches(':focus-visible')) show();
        }}
        onBlur={hide}
        onClick={hide}
        className={`${TAB_BASE} ${active ? TAB_ACTIVE : TAB_IDLE}`}
      >
        <Icon size={16} aria-hidden />
        {tab.label}
      </Link>
      {open && (
        // Padding, not margin, bridges the gap so moving onto the card keeps it open.
        <div className={`absolute top-full z-50 pt-2 ${alignRight ? 'right-0' : 'left-0'}`}>
          <ToolGuideCard
            id={cardId}
            role="tooltip"
            title={item.label}
            guide={guide}
            variant="full"
            active={open}
            className="w-80 max-w-[calc(100vw-2rem)]"
          />
        </div>
      )}
    </div>
  );
}

function TabDropdown({ tab, active, pathname, guides }: { tab: Tab; active: boolean; pathname: string; guides?: Guides }) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuId = useId();
  const current = tab.items.find((item) => item.href === pathname);
  // With a guide for every tool, the menu shows a small card per tool instead of a plain list.
  const itemGuides = tab.items.map((item) => guides?.[item.href]);
  const guided = itemGuides.every(Boolean);
  const firstGuide = itemGuides[0];
  const Icon = guided && firstGuide ? GUIDE_ICONS[firstGuide.icon] : null;
  // Measured on open so the wide menu stays on screen, however far in the button sits.
  const [placement, setPlacement] = useState<{ align: 'left' | 'right'; maxWidth: number }>({ align: 'left', maxWidth: GUIDED_MENU_WIDTH });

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
        onClick={() => {
          const box = buttonRef.current?.getBoundingClientRect();
          if (!open && box) {
            setPlacement(popoverPlacement({ anchorLeft: box.left, anchorRight: box.right, width: GUIDED_MENU_WIDTH, viewportWidth: window.innerWidth }));
          }
          setOpen((o) => !o);
        }}
        className={`${TAB_BASE} ${active ? TAB_ACTIVE : TAB_IDLE}`}
      >
        {Icon && <Icon size={16} aria-hidden />}
        {tab.label}
        {current && <span className="font-medium text-zinc-400">· {current.label}</span>}
        <ChevronDown size={14} aria-hidden className={`transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>

      {open && (
        <ul
          id={menuId}
          className={`absolute top-full z-50 mt-2 rounded-xl border border-zinc-800 bg-zinc-950 p-1 shadow-xl shadow-black/50 ${
            guided ? `w-md ${placement.align === 'right' ? 'right-0' : 'left-0'}` : 'left-0 min-w-52'
          }`}
          style={guided ? { maxWidth: placement.maxWidth } : undefined}
        >
          {tab.items.map((item, i) => {
            const isCurrent = item.href === pathname;
            const guide = guided ? itemGuides[i] : undefined;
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
                  {guide ? <ToolGuideCard title={item.label} guide={guide} variant="compact" /> : item.label}
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
