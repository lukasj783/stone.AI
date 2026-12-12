"use client";
import React from 'react';
import Link from 'next/link';
import ActionCard from '@/components/ui/ActionCard';
import { Info, Sparkles, Wand2, Play } from 'lucide-react';
import { motion } from 'framer-motion';
import { GUIDE_ICONS } from '@/components/workspace/GuideExample';
import { VIDEO_BASE, VIDEO_TOOLS } from '@/lib/workspace/video-tools';
import { toolHref } from '@/lib/workspace/resolve-tool';
import { VIDEO_TOOL_GUIDES } from '@/lib/workspace/tool-guides';

/** The tool cards, in this order; names, wording and icons come from the tools and their guides. */
const VIDEO_CARDS = [
  { slug: 'text-to-video', color: 'text-blue-500', isPopular: true },
  { slug: 'image-to-video', color: 'text-purple-500' },
  { slug: 'elements-to-video', color: 'text-orange-500' },
  { slug: 'video-to-video', color: 'text-emerald-500' },
].map((card) => {
  const tool = VIDEO_TOOLS.find((entry) => entry.slug === card.slug);
  const guide = VIDEO_TOOL_GUIDES[card.slug];
  if (!tool || !guide) throw new Error(`Video home names unknown tool "${card.slug}"`);
  return { ...card, title: tool.label, guide, href: toolHref(VIDEO_BASE, card.slug) };
});

export default function VideoSection() {

  return (
    <div className="flex flex-col gap-5">
        {/* Main Content Area */}
        <div className="flex-1 space-y-12 min-w-0">
          <header className="space-y-4">
            <motion.h1 
              initial={{ opacity: 0, x: -20 }}
              animate={{ opacity: 1, x: 0 }}
              className="text-4xl font-extrabold tracking-tight text-white"
            >
              All-in-One <span className="text-purple-500">Motion & Lipsync</span> Tools
            </motion.h1>
            <p className="text-zinc-400 text-lg max-w-2xl">
              Professional-grade video workflows for prompt-based motion, image lipsync, and motion-controlled clip transformation.
            </p>
          </header>

          <section className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {VIDEO_CARDS.map((tool, idx) => (
              <motion.div
                key={tool.slug}
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: idx * 0.1 }}
                className="space-y-2"
              >
                <Link href={tool.href} className="block rounded-2xl outline-none focus-visible:ring-2 focus-visible:ring-purple-500">
                  <ActionCard
                    title={tool.title}
                    desc={tool.guide.summary}
                    icon={GUIDE_ICONS[tool.guide.icon]}
                    color={tool.color}
                    isPopular={tool.isPopular}
                    className="h-44 px-7 py-6 cursor-pointer"
                  />
                </Link>
                {tool.guide.preview && (
                  <p className="flex gap-1.5 px-2 text-[11px] leading-snug text-amber-300/90">
                    <Info size={12} className="mt-px shrink-0" aria-hidden />
                    {tool.guide.preview}
                  </p>
                )}
              </motion.div>
            ))}
          </section>

          <section className="space-y-6 pt-6 border-t border-zinc-900">
            <h2 className="text-xl font-bold text-zinc-200">Additional Tools</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="p-6 rounded-2xl bg-zinc-900/50 border border-zinc-800 hover:border-zinc-700 transition-all flex items-center justify-between group cursor-pointer">
                <div className="flex items-center gap-4">
                  <div className="p-3 rounded-xl bg-zinc-800 ring-1 ring-white/5 transition-transform group-hover:scale-110"><Wand2 className="text-purple-400" size={20}/></div>
                  <div>
                    <div className="font-bold text-white group-hover:text-purple-400 transition-colors">Motion-Sync Video</div>
                    <div className="text-sm text-zinc-500">Sync actions to beats automatically</div>
                  </div>
                </div>
                <Play size={18} className="text-zinc-600 group-hover:text-white transition-all transform group-hover:translate-x-1" />
              </div>

              <div className="p-6 rounded-2xl bg-zinc-900/50 border border-zinc-800 hover:border-zinc-700 transition-all flex items-center justify-between group cursor-pointer text-left">
                <div className="flex items-center gap-4">
                  <div className="p-3 rounded-xl bg-zinc-800 ring-1 ring-white/5 transition-transform group-hover:scale-110"><Sparkles className="text-blue-400" size={20}/></div>
                  <div>
                    <div className="font-bold text-white group-hover:text-blue-400 transition-colors">Lip-Sync Video</div>
                    <div className="text-sm text-zinc-500">Professional audio-visual alignment</div>
                  </div>
                </div>
                <Play size={18} className="text-zinc-600 group-hover:text-white transition-all transform group-hover:translate-x-1" />
              </div>
            </div>
          </section>
        </div>
      </div>
  );
}
