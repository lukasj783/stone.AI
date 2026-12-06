"use client";
import React, { useEffect } from 'react';
import WorkspaceTabs from './WorkspaceTabs';
import { scheduleIdle } from '@/lib/workspace/schedule-idle';
import type { Tab } from '@/lib/workspace/tabs';

type WorkspaceFrameProps = {
  /** Accessible name of the tab bar, e.g. "Image tools". */
  label: string;
  tabs: readonly Tab[];
  /** Warms the section's tool panels once the frame is on screen. Pass a stable function: it runs once per identity. */
  preload?: () => void;
  children: React.ReactNode;
};

/**
 * The part of a workspace that stays mounted while the user switches tools:
 * the tab bar with the credits box. The current tool renders as `children`,
 * full width below it.
 */
export default function WorkspaceFrame({ label, tabs, preload, children }: WorkspaceFrameProps) {
  // Warm the other tools while the browser is idle, so switching to them doesn't wait.
  useEffect(() => (preload ? scheduleIdle(preload, window) : undefined), [preload]);

  return (
    <div data-workspace-frame className="flex flex-col gap-5">
      <WorkspaceTabs label={label} tabs={tabs} />
      <div className="min-w-0">{children}</div>
    </div>
  );
}
