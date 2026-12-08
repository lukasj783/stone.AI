"use client";

import { History, MessageSquare, Bot } from 'lucide-react';

interface BottomPanelProps {
  activeView: string;
}

export function StudioBottomPanel({ activeView }: BottomPanelProps) {
  // The timeline view brings its own tracks and toolbar (TimelineEditor).
  if (activeView === 'timeline') return null;

  return (
    <div className="h-10 border-t border-zinc-800 bg-zinc-900 flex items-center justify-between px-4 shrink-0 text-sm z-10">
      <div className="flex items-center gap-6 text-zinc-400">
        <button className="flex items-center gap-2 hover:text-zinc-100 transition-colors">
          <Bot className="w-4 h-4 text-violet-500" />
          <span>AI Assistant</span>
        </button>
        <button className="flex items-center gap-2 hover:text-zinc-100 transition-colors">
          <History className="w-4 h-4" />
          <span>Version History</span>
        </button>
      </div>

      <div className="flex items-center gap-4 text-zinc-400">
        <button className="flex items-center gap-2 hover:text-zinc-100 transition-colors">
          <MessageSquare className="w-4 h-4" />
          <span>Comments (3)</span>
        </button>
      </div>
    </div>
  );
}
