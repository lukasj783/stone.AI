"use client";

import { useLayoutEffect, useRef, useState, type JSX, type ReactNode } from 'react';
import { Calendar, Image as ImageIcon, Layers, Search, Star, Video, type LucideIcon } from 'lucide-react';
import { cn } from '@/lib/utils';
import { TabBarPortal } from '../TabBarSlot';

export type HistoryTab = 'Video' | 'Image' | 'Album';

/** Where the form and the results sit side by side (Tailwind's lg). Below it they stack. */
const SIDE_BY_SIDE = '(min-width: 1024px)';
/** The panel's least height, as min-h-80. */
const MIN_PANEL = 320;

/**
 * The least height that takes the panel down to the bottom of the window, keeping the page's
 * own space below it, with the page scrolled to the top. Undefined where the form and the results
 * stack, and when the window is too short for it to matter.
 */
function usePanelMinHeight(panelRef: { current: HTMLDivElement | null }): number | undefined {
  const [minHeight, setMinHeight] = useState<number>();

  useLayoutEffect(() => {
    const panel = panelRef.current;
    if (!panel) return;
    const sideBySide = window.matchMedia(SIDE_BY_SIDE);

    const measure = () => {
      if (!sideBySide.matches) {
        setMinHeight(undefined);
        return;
      }
      const box = panel.getBoundingClientRect();
      const page = panel.closest('main') ?? document.body;
      // What follows the panel on the page: its padding and anything below; the same however tall the panel is.
      const below = page.getBoundingClientRect().bottom - box.bottom;
      const fill = Math.floor(window.innerHeight - (box.top + window.scrollY) - below);
      setMinHeight(fill > MIN_PANEL ? fill : undefined);
    };

    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(document.body);
    window.addEventListener('resize', measure);
    sideBySide.addEventListener('change', measure);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', measure);
      sideBySide.removeEventListener('change', measure);
    };
  }, [panelRef]);

  return minHeight;
}

const TABS: readonly { id: HistoryTab; Icon: LucideIcon; noun: string }[] = [
  { id: 'Video', Icon: Video, noun: 'videos' },
  { id: 'Image', Icon: ImageIcon, noun: 'images' },
  { id: 'Album', Icon: Layers, noun: 'albums' },
];

const TOOL_BUTTON =
  'flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-zinc-800 bg-zinc-900 text-zinc-400 transition-colors hover:text-white disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:text-zinc-400';

interface ControlsProps {
  tab: HistoryTab;
  onTabChange: (tab: HistoryTab) => void;
  searchable: boolean;
  tabs: readonly HistoryTab[];
  className?: string;
}

/** The Video, Image and Album switch with a short search and filters, sized to fit beside the tool tabs. */
function HistoryControls({ tab, onTabChange, searchable, tabs, className }: ControlsProps): JSX.Element {
  const noun = TABS.find((entry) => entry.id === tab)?.noun ?? 'assets';
  const idleTitle = searchable ? undefined : `No ${noun} to search yet`;

  return (
    <div className={cn('items-center gap-1.5', className)}>
      <div role="tablist" aria-label="Results" className="flex rounded-lg border border-zinc-800 bg-zinc-900/60 p-0.5">
        {TABS.filter((entry) => tabs.includes(entry.id)).map(({ id, Icon }) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={tab === id}
            onClick={() => onTabChange(id)}
            className={cn(
              'flex h-6 items-center gap-1 rounded-md px-1.5 text-xs font-semibold transition-colors outline-none focus-visible:ring-2 focus-visible:ring-zinc-600',
              tab === id ? 'bg-zinc-800 text-white' : 'text-zinc-500 hover:text-zinc-300',
            )}
          >
            <Icon size={12} aria-hidden />
            {id}
          </button>
        ))}
      </div>

      <div className="relative w-40">
        <Search className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-zinc-600" size={12} aria-hidden />
        <input
          type="search"
          aria-label={`Search ${noun}`}
          placeholder={`Search ${noun}`}
          disabled={!searchable}
          title={idleTitle}
          className="h-7 w-full rounded-lg border border-zinc-800 bg-zinc-900/50 pl-7 pr-2 text-xs text-zinc-300 placeholder:text-zinc-600 focus:border-zinc-700 focus:outline-none disabled:cursor-not-allowed disabled:opacity-40"
        />
      </div>
      <button type="button" aria-label="Filter by date" title={idleTitle ?? 'Filter by date'} disabled={!searchable} className={TOOL_BUTTON}>
        <Calendar size={13} aria-hidden />
      </button>
      <button type="button" aria-label="Show favorites" title={idleTitle ?? 'Show favorites'} disabled={!searchable} className={TOOL_BUTTON}>
        <Star size={13} aria-hidden />
      </button>
    </div>
  );
}

const ALL_TABS: readonly HistoryTab[] = ['Video', 'Image', 'Album'];

/**
 * The right-hand panel of the Video and Image tools. Its Video, Image and Album switch and search sit at
 * the right end of the tool tab bar on wide screens (1280px and up), so the panel starts level
 * with the controls beside it; on narrower screens they sit above the panel. The search and
 * filters are disabled while the open tab has nothing to search.
 */
export function HistoryPanel({
  tab,
  onTabChange,
  searchable,
  tabs = ALL_TABS,
  bodyClassName,
  children,
}: {
  tab: HistoryTab;
  onTabChange: (tab: HistoryTab) => void;
  /** Whether the open tab has anything to search or filter. */
  searchable: boolean;
  /** Which of Video, Image and Album to offer; all three when not given. */
  tabs?: readonly HistoryTab[];
  bodyClassName?: string;
  children: ReactNode;
}): JSX.Element {
  const controls = { tab, onTabChange, searchable, tabs };
  const panelRef = useRef<HTMLDivElement>(null);
  const minHeight = usePanelMinHeight(panelRef);
  return (
    <div className="flex min-w-0 flex-1 flex-col gap-3">
      <TabBarPortal>
        <HistoryControls {...controls} className="hidden xl:flex" />
      </TabBarPortal>
      <HistoryControls {...controls} className="flex flex-wrap xl:hidden" />

      {/* Reaches the bottom of the window where it sits beside the form, so results get that room. */}
      <div
        ref={panelRef}
        className={cn('relative min-h-80 flex-1 overflow-hidden rounded-3xl border border-zinc-900 bg-zinc-950/50', bodyClassName)}
        style={{ minHeight }}
      >
        {children}
      </div>
    </div>
  );
}

/**
 * What a history tab shows when it has nothing yet: a small icon, a title, a line of help and
 * an optional action, near the top of the panel so it stays in view however tall the panel grows.
 */
export function HistoryEmptyState({
  icon: Icon,
  title,
  body,
  action,
}: {
  icon: LucideIcon;
  title: string;
  body: string;
  action?: { label: string; onClick: () => void };
}): JSX.Element {
  return (
    <div className="flex flex-col items-center px-6 pt-16 text-center">
      <span aria-hidden className="mb-4 flex h-12 w-12 items-center justify-center rounded-2xl border border-zinc-800 bg-zinc-900 text-zinc-500">
        <Icon size={22} />
      </span>
      <h3 className="text-sm font-semibold text-zinc-200">{title}</h3>
      <p className="mt-1 max-w-64 text-xs leading-relaxed text-zinc-500">{body}</p>
      {action && (
        <button
          type="button"
          onClick={action.onClick}
          className="mt-4 rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-xs font-semibold text-zinc-200 transition-colors hover:border-zinc-600 hover:text-white"
        >
          {action.label}
        </button>
      )}
    </div>
  );
}
