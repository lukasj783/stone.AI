import { AlertCircle, Loader } from 'lucide-react';
import type { HandoffImage } from '@/lib/workspace/use-handoff-image';

/** Says that an image sent from another tool is loading, or that it failed. Renders nothing otherwise. */
export default function HandoffNotice({ handoff, className = '' }: { handoff: HandoffImage; className?: string }) {
  if (handoff.loading) {
    return (
      <div role="status" className={`flex items-center gap-2 rounded-xl border border-zinc-800 bg-zinc-900/60 px-4 py-3 text-sm text-zinc-300 ${className}`}>
        <Loader size={16} className="animate-spin text-zinc-400" aria-hidden />
        Loading your image…
      </div>
    );
  }
  if (handoff.error) {
    return (
      <div role="alert" className={`flex items-center gap-2 rounded-xl border border-red-900/60 bg-red-950/40 px-4 py-3 text-sm text-red-300 ${className}`}>
        <AlertCircle size={16} aria-hidden />
        {handoff.error}
      </div>
    );
  }
  return null;
}
