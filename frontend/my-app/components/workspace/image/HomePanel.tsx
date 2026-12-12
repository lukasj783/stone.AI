"use client";
import React, { useState, useEffect } from 'react';
import ActionCard from '@/components/ui/ActionCard';
import Link from 'next/link';
import { ArrowRight, Info } from 'lucide-react';
import { motion } from 'framer-motion';
import { supabase } from '@/lib/supabaseClient';
import GuideExample, { GUIDE_ICONS } from '@/components/workspace/GuideExample';
import { IMAGE_BASE, IMAGE_TOOLS } from '@/lib/workspace/image-tools';
import { toolHref } from '@/lib/workspace/resolve-tool';
import { IMAGE_TOOL_GUIDES, type ToolGuide } from '@/lib/workspace/tool-guides';

/** A tool's menu name, guide and address, for Home's cards. */
function toolCard(slug: string): { title: string; guide: ToolGuide; href: string } {
  const tool = IMAGE_TOOLS.find((entry) => entry.slug === slug);
  const guide = IMAGE_TOOL_GUIDES[slug];
  if (!tool || !guide) throw new Error(`Home names unknown image tool "${slug}"`);
  return { title: tool.label, guide, href: toolHref(IMAGE_BASE, slug) };
}

/** The big cards at the top: a picture (or clip) each, from the tool's guide. */
const HERO_TOOLS = [
  { slug: 'create', buttonText: 'Create Now', gradient: 'bg-linear-to-br from-purple-900/50 to-indigo-900/50' },
  { slug: 'chat', buttonText: 'Edit in Chat', gradient: 'bg-linear-to-br from-blue-900/50 to-cyan-900/50' },
  { slug: 'edit', buttonText: 'Edit in Canvas', gradient: 'bg-linear-to-br from-pink-900/50 to-rose-900/50' },
].map((hero) => ({ ...hero, ...toolCard(hero.slug) }));

/** The smaller tool cards, in this order. */
const LISTED_TOOLS = [
  { slug: 'multiple-angle', color: 'text-blue-400', badgeText: 'New' },
  { slug: 'face-swap', color: 'text-green-400', badgeText: 'New' },
  { slug: 'upscale', color: 'text-purple-400' },
  { slug: 'character', color: 'text-yellow-400' },
  { slug: 'train', color: 'text-red-400' },
].map((listed) => ({ ...listed, ...toolCard(listed.slug) }));

// Inline HeroCard Component
const HeroCard = ({ title, guide, href, buttonText, gradient }: { title: string, guide: ToolGuide, href: string, buttonText: string, gradient: string }) => {
  return (
    <Link href={href} className="block rounded-2xl outline-none focus-visible:ring-2 focus-visible:ring-yellow-500">
    <motion.div
      whileHover={{ y: -5, scale: 1.02 }}
      whileTap={{ scale: 0.98 }}
      transition={{ duration: 0.3 }}
      className={`relative overflow-hidden rounded-2xl border border-zinc-800 p-6 flex flex-col justify-end h-64 group cursor-pointer shadow-lg hover:shadow-2xl hover:shadow-purple-500/10 transition-shadow ${gradient}`}
    >
      <GuideExample
        example={guide.example}
        icon={guide.icon}
        active
        sizes="(min-width: 768px) 33vw, 100vw"
        className="absolute inset-0 aspect-auto h-full w-full bg-transparent transition-transform duration-700 group-hover:scale-105"
      />
      {/* Darkens the lower part so the title and button stay readable over the picture. */}
      <div className="absolute inset-0 bg-linear-to-t from-black/90 via-black/40 to-black/10 group-hover:via-black/50 transition-colors duration-300" />
      
      {/* Content */}
      <div className="relative z-10 space-y-3">
        <h3 className="text-2xl font-bold text-white tracking-tight">{title}</h3>
        <p className="text-zinc-200 text-sm font-medium">{guide.summary}</p>
        {/* Looks like a button; the whole card is the link. */}
        <motion.span
          whileHover={{ x: 2, backgroundColor: "#f4f4f5" }}
          className="mt-2 w-full py-2.5 rounded-lg bg-white text-black font-bold text-sm flex items-center justify-center gap-2 transition-colors"
        >
          {buttonText}
          <motion.span
            initial={{ x: 0 }}
            whileHover={{ x: 3 }}
          >
            <ArrowRight size={14} />
          </motion.span>
        </motion.span>
      </div>
    </motion.div>
    </Link>
  );
};

export default function HomePanel() {
  const [recentImages, setRecentImages] = useState<string[]>([]);

  useEffect(() => {
    async function fetchRecentGenerations() {
      try {
        const { data, error } = await supabase
          .from('image_generations')
          .select('result_images')
          .order('created_at', { ascending: false })
          .limit(4);

        if (!error && data) {
          const images: string[] = [];
          data.forEach((row: { result_images?: unknown }) => {
            if (Array.isArray(row.result_images)) {
              images.push(...row.result_images.filter((url): url is string => typeof url === 'string'));
            }
          });
          setRecentImages(images.slice(0, 4));
        }
      } catch (err) {
        console.error("Error fetching recent images:", err);
      }
    }
    fetchRecentGenerations();
  }, []);

  return (
        <div className="flex-1 space-y-10 min-w-0">
          <header className="space-y-2">
            <motion.h1 
              initial={{ opacity: 0, x: -20 }}
              animate={{ opacity: 1, x: 0 }}
              className="text-4xl font-extrabold tracking-tight text-white"
            >
              All-in-One <span className="text-yellow-500">Image Creation</span> Tools
            </motion.h1>
          </header>

          {/* Hero Grid */}
          <section className="grid grid-cols-1 md:grid-cols-3 gap-6">
             {HERO_TOOLS.map((tool, idx) => (
              <motion.div
                key={tool.slug}
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: idx * 0.1 }}
              >
                <HeroCard title={tool.title} guide={tool.guide} href={tool.href} buttonText={tool.buttonText} gradient={tool.gradient} />
              </motion.div>
            ))}
          </section>

          {/* Tools Section */}
          <section className="space-y-6">
            <h2 className="text-xl font-bold text-zinc-200 border-l-4 border-yellow-500 pl-4">Image Tools</h2>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {LISTED_TOOLS.map((tool, idx) => (
                <motion.div
                  key={tool.slug}
                  initial={{ opacity: 0, scale: 0.95 }}
                  animate={{ opacity: 1, scale: 1 }}
                  transition={{ delay: 0.2 + (idx * 0.05) }}
                  className="space-y-2"
                >
                  <Link href={tool.href} className="block rounded-2xl outline-none focus-visible:ring-2 focus-visible:ring-yellow-500">
                    <ActionCard
                      title={tool.title}
                      desc={tool.guide.summary}
                      icon={GUIDE_ICONS[tool.guide.icon]}
                      color={tool.color}
                      badgeText={tool.badgeText}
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
            </div>
          </section>

          {/* Recent Generations Section */}
          {recentImages.length > 0 && (
            <section className="space-y-6 pt-6">
              <div className="flex items-center justify-between">
                <h2 className="text-xl font-bold text-zinc-200 border-l-4 border-yellow-500 pl-4">Recent Generations</h2>
                <Link href="/assets" className="text-sm text-zinc-400 hover:text-white transition-colors">
                  View all
                </Link>
              </div>
              <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                {recentImages.map((url, idx) => (
                  <motion.div
                    key={idx}
                    initial={{ opacity: 0, scale: 0.95 }}
                    animate={{ opacity: 1, scale: 1 }}
                    transition={{ delay: idx * 0.1 }}
                    className="aspect-square rounded-2xl bg-zinc-900 border border-zinc-800/50 overflow-hidden"
                  >
                    <div 
                      className="w-full h-full bg-cover bg-center hover:scale-105 transition-transform duration-500"
                      style={{ backgroundImage: `url('${url}')` }}
                    />
                  </motion.div>
                ))}
              </div>
            </section>
          )}
        </div>
  );
}
