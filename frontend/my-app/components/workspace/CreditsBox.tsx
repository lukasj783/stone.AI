import { CreditCard } from 'lucide-react';

/** Placeholder credits box shown once in each workspace's left column. */
export default function CreditsBox() {
  return (
    <div className="p-5 rounded-2xl bg-linear-to-br from-zinc-900 to-black border border-zinc-800 space-y-4">
      <div className="flex items-center gap-2 text-zinc-400">
        <CreditCard size={14}/>
        <span className="text-[10px] font-bold uppercase tracking-wider">Remaining Credits</span>
      </div>
      <div className="space-y-1">
        <div className="text-2xl font-black text-white">480</div>
        <div className="w-full h-1 bg-zinc-800 rounded-full overflow-hidden">
          <div className="w-[40%] h-full bg-yellow-500" />
        </div>
      </div>
      <button className="w-full py-2 rounded-lg bg-yellow-500 text-black text-xs font-bold hover:bg-yellow-400 transition-colors">
        Upgrade Now
      </button>
    </div>
  );
}
