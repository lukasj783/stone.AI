"use client";
import React, { useEffect } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import CreditsBox from './CreditsBox';
import { toolHref } from '@/lib/workspace/resolve-tool';
import { scheduleIdle } from '@/lib/workspace/schedule-idle';
import type { ToolEntry } from '@/lib/workspace/types';

type WorkspaceFrameProps = {
  /** Heading above the tool menu, e.g. "Image Controls". */
  title: string;
  /** Section base path, e.g. "/image". */
  base: string;
  tools: readonly ToolEntry[];
  /** Warms the section's tool panels once the frame is on screen. Pass a stable function: it runs once per identity. */
  preload?: () => void;
  children: React.ReactNode;
};

/**
 * The part of a workspace that stays mounted while the user switches tools:
 * the tool menu and the credits box. The current tool renders as `children`.
 */
export default function WorkspaceFrame({ title, base, tools, preload, children }: WorkspaceFrameProps) {
  const pathname = usePathname();

  // Warm the other tools while the browser is idle, so switching to them doesn't wait.
  useEffect(() => (preload ? scheduleIdle(preload, window) : undefined), [preload]);

  return (
    <div data-workspace-frame className="flex flex-col lg:flex-row gap-5">
      <aside className="lg:w-52 space-y-8 shrink-0">
        <div className="space-y-4">
          <h3 className="text-[10px] font-bold text-zinc-600 uppercase tracking-widest px-4">{title}</h3>
          <div className="space-y-1">
            {tools.map((tool) => {
              const href = toolHref(base, tool.slug);
              return (
                <Link
                  key={tool.slug}
                  href={href}
                  className={`block w-full text-left px-4 py-2.5 rounded-lg text-sm font-bold transition-all ${
                    pathname === href
                      ? 'bg-zinc-900 text-white border border-zinc-800'
                      : 'text-zinc-500 hover:text-zinc-300 hover:bg-zinc-900/40'
                  }`}
                >
                  {tool.label}
                </Link>
              );
            })}
          </div>
        </div>

        <CreditsBox />
      </aside>

      <div className="flex-1 min-w-0">{children}</div>
    </div>
  );
}
