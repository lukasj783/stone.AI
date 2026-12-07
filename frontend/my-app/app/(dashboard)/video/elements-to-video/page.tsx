"use client";
import React, { useState } from 'react';
import {
  Plus,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { ControlsCard, FIELD_BOX, Field, RunButton } from '@/components/workspace/ControlsForm';
import VideoModelPicker from '@/components/workspace/video/VideoModelPicker';

export default function ElementsToVideoPage() {
  const [selectedModel, setSelectedModel] = useState('kling-2.6');

  const models = [
    { 
      id: 'seedance-1.5-pro', 
      name: 'Seedance 1.5 Pro', 
      description: 'The highest motion quality, and is consistent over long duration',
      tag: 'NEW',
      tagColor: 'bg-orange-500',
      hasAudio: true,
      color: 'bg-orange-500'
    },
    { 
      id: 'kling-2.6', 
      name: 'Kling 2.6', 
      description: 'Optimized for high-fidelity video generation with excellent motion',
      color: 'bg-emerald-500'
    },
    { 
      id: 'veo-3', 
      name: 'Veo 3', 
      description: 'Advanced temporal consistency and artistic style control',
      tag: 'BETA',
      tagColor: 'bg-blue-500',
      color: 'bg-blue-500'
    },
    { 
      id: 'gen-4', 
      name: 'Gen-4 Turbo', 
      description: 'Lightning fast generation with reliable physics',
      color: 'bg-purple-500'
    }
  ];

  return (
    <div className="flex flex-col lg:flex-row gap-5 h-full">
        {/* Left: every input in one container, Create pinned in its footer */}
        <ControlsCard
          className="w-full lg:w-96 shrink-0"
          footer={
            <RunButton onClick={() => {}} disabled ready={false}>
              Create
            </RunButton>
          }
        >
          <VideoModelPicker models={models} value={selectedModel} onChange={setSelectedModel} />

          <Field label="Elements">
            <div className={cn(FIELD_BOX, 'flex flex-col items-center gap-2 border-dashed border-zinc-700 px-4 py-6 text-center')}>
              <div className="flex h-10 w-10 items-center justify-center rounded-full bg-zinc-800 text-zinc-500">
                <Plus size={20} aria-hidden />
              </div>
              <p className="text-sm font-semibold text-white">Add elements to your canvas</p>
              <p className="max-w-xs text-[11px] leading-snug text-zinc-500">
                Position graphics, stickers, and shapes to be integrated into your video generation.
              </p>
              <button type="button" className="mt-1 h-8 rounded-lg border border-zinc-700 bg-zinc-800 px-4 text-xs font-bold text-white transition-colors hover:bg-zinc-700">
                Open Element Library
              </button>
            </div>
          </Field>
        </ControlsCard>

        {/* --- History Panel --- */}
        <div className="flex-1 min-w-0 flex flex-col gap-4">
          <div className="flex items-center justify-between border-b border-zinc-900 pb-2">
            <div className="flex gap-6">
               <button className="text-sm font-bold text-white relative pb-2 border-b-2 border-blue-500">Video</button>
               <button className="text-sm font-bold text-zinc-500 hover:text-zinc-300 transition-colors pb-2">Image</button>
               <button className="text-sm font-bold text-zinc-500 hover:text-zinc-300 transition-colors pb-2">Album</button>
            </div>
          </div>
          
          <div className="flex-1 bg-zinc-950/50 border border-zinc-900 rounded-3xl flex flex-col items-center justify-center p-8 text-center space-y-6">
             <div className="opacity-20 grayscale scale-75">
                 <img src="https://api.dicebear.com/7.x/bottts/svg?seed=elements" alt="Mascot" className="w-32 h-32 mx-auto" />
             </div>
             <p className="text-sm text-zinc-500 font-medium">No elements in this project yet.</p>
          </div>
        </div>

      </div>
  );
}
