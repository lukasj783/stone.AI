"use client";
import React, { useEffect, useState } from 'react';
import { usePathname } from 'next/navigation';
import WorkspaceTabs from './WorkspaceTabs';
import { TabBarSlotContext } from './TabBarSlot';
import { scheduleIdle } from '@/lib/workspace/schedule-idle';
import type { Tab } from '@/lib/workspace/tabs';
import type { ToolGuide } from '@/lib/workspace/tool-guides';

type WorkspaceFrameProps = {
  /** Accessible name of the tab bar, e.g. "Image tools". */
  label: string;
  tabs: readonly Tab[];
  /** Warms the section's tool panels once the frame is on screen. Pass a stable function: it runs once per identity. */
  preload?: () => void;
  /** Addresses of `full` tools, which take the whole content area: the tab bar is hidden there. */
  fullHrefs?: readonly string[];
  /** Tool guides keyed by the address each tab links to; tabs with one show its icon and guide card. */
  guides?: Readonly<Record<string, ToolGuide>>;
  children: React.ReactNode;
};

/**
 * The part of a workspace that stays mounted while the user switches tools:
 * the tab bar. The current tool renders as `children`,
 * full width below it.
 */
export default function WorkspaceFrame({ label, tabs, preload, fullHrefs, guides, children }: WorkspaceFrameProps) {
  const pathname = usePathname();
  const isFull = fullHrefs?.includes(pathname) ?? false;
  // The right end of the tab bar, where a tool can put its own controls (see TabBarPortal).
  const [slot, setSlot] = useState<HTMLElement | null>(null);

  // Warm the other tools while the browser is idle, so switching to them doesn't wait.
  useEffect(() => (preload ? scheduleIdle(preload, window) : undefined), [preload]);

  return (
    <div data-workspace-frame className="flex flex-col gap-5">
      {/* Hidden rather than unmounted on full tools, so it stays put when the user switches back. */}
      <div hidden={isFull}>
        <WorkspaceTabs label={label} tabs={tabs} guides={guides} slotRef={setSlot} />
      </div>
      <TabBarSlotContext.Provider value={slot}>
        <div className="min-w-0">{children}</div>
      </TabBarSlotContext.Provider>
    </div>
  );
}
