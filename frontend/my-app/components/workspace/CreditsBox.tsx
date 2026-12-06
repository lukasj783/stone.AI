import { CreditCard } from 'lucide-react';

/** Placeholder credits pill shown at the right end of each workspace's tab bar. */
export default function CreditsBox() {
  return (
    <div className="flex items-center gap-3 rounded-xl border border-zinc-800 bg-zinc-900/40 py-1.5 pl-3 pr-1.5">
      <CreditCard size={14} aria-hidden className="text-zinc-400" />
      <div className="space-y-1">
        <div className="text-sm font-black leading-none text-white">
          480 <span className="text-[10px] font-bold uppercase tracking-wider text-zinc-500">credits left</span>
        </div>
        <div className="h-1 w-24 overflow-hidden rounded-full bg-zinc-800">
          <div className="h-full w-[40%] bg-yellow-500" />
        </div>
      </div>
      <button
        type="button"
        className="rounded-lg bg-yellow-500 px-3 py-1.5 text-xs font-bold text-black transition-colors hover:bg-yellow-400"
      >
        Upgrade
      </button>
    </div>
  );
}
