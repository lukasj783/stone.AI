"use client";
/* eslint-disable @next/next/no-img-element -- images are local uploads or provider URLs; next/image adds nothing here */
import { readApiError } from '@/lib/api/errors';
import React, { useEffect, useState, useRef } from 'react';
import { HighlightTextarea } from "@/components/ui/HighlightTextarea";
import ImagePreviewModal, { type ImagePreview } from "@/components/ui/ImagePreviewModal";
import {
  Upload,
  MessageSquare,
  Image as ImageIcon,
  Sparkles,
  Plus,
  Info,
  ArrowRight,
  X,
  Loader,
  CheckCircle,
  Download,
  Maximize2,
  Zap,
} from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import Link from 'next/link';
import { cn } from '@/lib/utils';
import { listStoryboardModels } from '@/lib/api/image-generation';
import { providerName, storyboardChoices, type ImageModelChoice } from '@/lib/workspace/image-models';
import { downloadFileName, downloadImage } from '@/lib/workspace/image-files';
import { ResultSkeleton } from '@/components/workspace/image/ResultTile';
import ImageModelPicker from '@/components/workspace/image/ImageModelPicker';
import { supabase } from '@/lib/supabaseClient';
import { ErrorBanner } from '@/components/ui/ErrorBanner';
import {
  ControlsCard,
  FIELD_BOX,
  Field,
  FieldGroup,
  RunButton,
  Segmented,
  SelectField,
  Stepper,
} from '@/components/workspace/ControlsForm';

// Chat to Edit's own models; the storyboard's edit models are added after these once loaded.
const chatModels: ImageModelChoice[] = [
  { id: 'nanobanana', name: 'Nano Banana Pro', maker: 'Google', provider: 'replicate' },
  { id: 'nanobanana2', name: 'Nano Banana 2', maker: 'Google', provider: 'replicate', tag: 'New' },
  { id: 'google/nano-banana-pro/edit-multi', name: 'Nano Banana Pro Edit Multi', maker: 'Google', provider: 'wavespeed' },
  { id: 'google/nano-banana/edit', name: 'Nano Banana Edit', maker: 'Google', provider: 'wavespeed' },
  { id: 'google/nano-banana-pro/edit', name: 'Nano Banana Pro Edit', maker: 'Google', provider: 'wavespeed' },
  { id: 'seedream45', name: 'Seedream 4.5', maker: 'ByteDance', provider: 'replicate' },
  { id: 'bytedance/seedream-v4.5/edit', name: 'Seedream 4.5 Edit', maker: 'ByteDance', provider: 'wavespeed' },
  { id: 'bytedance/seedream-v5.0-lite/edit-sequential', name: 'Seedream 5.0 Lite Sequential', maker: 'ByteDance', provider: 'wavespeed' },
  { id: 'flux-klein', name: 'FLUX.2 [klein] 9B', maker: 'Black Forest Labs', provider: 'replicate' },
];
const CHAT_MODEL_IDS = new Set(chatModels.map((model) => model.id));
const DEFAULT_CHAT_MODEL = chatModels[1]; // Nano Banana 2 on Replicate

const sizePresetToAspectRatio: Record<string, string> = {
  'Classic (4:3)': '4:3',
  'Square (1:1)': '1:1',
  'Portrait (3:4)': '3:4',
  'Landscape (16:9)': '16:9',
  'Panoramic (21:9)': '21:9',
  'Cinematic (2.39:1)': '2.39:1',
};

export default function ChatPanel() {
  const fileInputRef = useRef<HTMLInputElement>(null);


  // State management
  const [message, setMessage] = useState('');
  const [selectedModel, setSelectedModel] = useState<ImageModelChoice>(DEFAULT_CHAT_MODEL);
  const [storyboardModels, setStoryboardModels] = useState<ImageModelChoice[]>([]);
  const models = [...chatModels, ...storyboardModels];
  const [numImages, setNumImages] = useState(1);
  const [sizePreset, setSizePreset] = useState('Classic (4:3)');
  const [resolution, setResolution] = useState('1K');
  const [uploadedImages, setUploadedImages] = useState<Array<{url: string, file: File | null, tag: string, supabaseUrl?: string}>>([]);
  const [chatHistory, setChatHistory] = useState<Array<{ role: 'user' | 'assistant'; content: string; image?: string }>>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | Error | null>(null);
  const [generatedImages, setGeneratedImages] = useState<string[]>([]);
  const [activePreviewIndex, setActivePreviewIndex] = useState(0);
  const [showOriginal, setShowOriginal] = useState(false);
  const [lastPrompt, setLastPrompt] = useState('');

  // Modal Preview states
  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewImages, setPreviewImages] = useState<ImagePreview[]>([]);
  const [previewIndex, setPreviewIndex] = useState(0);

  // Add the storyboard's edit models. If the list can't load, the panel's own models still work.
  useEffect(() => {
    let active = true;
    listStoryboardModels()
      .then((options) => { if (active) setStoryboardModels(storyboardChoices(options, CHAT_MODEL_IDS)); })
      .catch(() => {});
    return () => { active = false; };
  }, []);

  const openPreview = (type: 'uploaded' | 'generated', index: number) => {
    let images: ImagePreview[] = [];
    if (type === 'uploaded') {
      images = uploadedImages.map((img, i) => ({
        id: `up-${i}`,
        url: img.url,
        prompt: 'Uploaded Image',
        model: 'Input',
      }));
    } else {
      images = generatedImages.map((img, i) => ({
        id: `gen-${i}`,
        url: img,
        prompt: lastPrompt || 'Output Image',
        model: selectedModel.name,
        provider: providerName(selectedModel.provider),
        beforeUrl: uploadedImages[0]?.url,
      }));
    }
    setPreviewImages(images);
    setPreviewIndex(index);
    setPreviewOpen(true);
  };

  // Handle file upload
  const handleFileUpload = (event: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files || []);
    if (files.length > 0) {
      const validFiles = files.filter(f => f.type.startsWith('image/'));
      
      if (validFiles.length === 0) {
        setError('Please select valid image files');
        return;
      }

      validFiles.forEach((file) => {
        const reader = new FileReader();
        reader.onload = (e) => {
          setUploadedImages(prev => {
            const newTag = `image${prev.length + 1}`;
            return [...prev, { url: e.target?.result as string, file, tag: newTag }];
          });
          setError(null);
        };
        reader.readAsDataURL(file);
      });
    }
  };

  // Generate image with backend
  const handleGenerateImage = async () => {
    if (!message.trim() || uploadedImages.length === 0) {
      setError('Please provide both a prompt and at least one image');
      return;
    }

    setIsLoading(true);
    setError(null);

    try {
      const uploadedMap: Record<string, string> = {};

      for (const img of uploadedImages) {
        if (img.file && !img.supabaseUrl) {
          const fileExt = img.file.name.split('.').pop();
          const fileName = `${Date.now()}-${Math.random().toString(36).substring(2)}.${fileExt}`;
          const filePath = `${fileName}`;

          const { error: uploadError } = await supabase.storage
            .from('user-images')
            .upload(filePath, img.file);

          if (uploadError) throw uploadError;

          const { data: publicUrlData } = supabase.storage
            .from('user-images')
            .getPublicUrl(filePath);

          uploadedMap[img.tag] = publicUrlData.publicUrl;
        } else if (img.supabaseUrl) {
          uploadedMap[img.tag] = img.supabaseUrl;
        } else if (!img.file && !img.supabaseUrl) {
           uploadedMap[img.tag] = img.url; // Use standard url if both file and supabaseUrl are missing
        }
      }

      const payload = {
        model: selectedModel.id,
        provider: selectedModel.provider,
        prompt: message,
        aspect_ratio: sizePresetToAspectRatio[sizePreset] ?? '4:3',
        num_images: numImages,
        image_mapping: uploadedMap,
        ...(selectedModel.id === 'nanobanana2' && { resolution: resolution })
      };

      const response = await fetch(`${process.env.NEXT_PUBLIC_API_URL || 'http://localhost:8000'}/api/image/generate-with-image`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
      });

      if (!response.ok) await readApiError(response, 'Failed to generate image');

      const data = await response.json();
      const imageUrls = data.images || (Array.isArray(data) ? data : []);
      if (imageUrls.length > 0) {
        setGeneratedImages(imageUrls);
        setActivePreviewIndex(0);
        setLastPrompt(message);
        setChatHistory([
          ...chatHistory,
          { role: 'user', content: message, image: uploadedImages[0].url },
          { role: 'assistant', content: `Generated ${imageUrls.length} image(s) using ${selectedModel.name}` },
        ]);
        setMessage('');
      } else {
        throw new Error('No images generated');
      }
    } catch (err) {
      setError(err instanceof Error ? err : 'An error occurred');
      console.error('Generation error:', err);
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="flex flex-col gap-5">
        {/* Main Content Area */}
        <div className="flex-1 min-w-0 flex flex-col gap-4">
          {/* Header Row */}
          <div className="flex items-center gap-3">
            <div className="flex items-center gap-2">
              <MessageSquare className="text-zinc-400" size={20} />
              <h1 className="text-lg font-bold text-white">Chat to Edit</h1>
              <Info size={14} className="text-zinc-500 cursor-pointer hover:text-zinc-300" />
            </div>
          </div>

          {/* Main Content Grid */}
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 flex-1 min-h-0">
            {/* Left Panel: every input in one container, Generate pinned in its footer */}
            <ControlsCard
              className="xl:col-span-4"
              footer={
                <>
                  <ErrorBanner error={error} onDismiss={() => setError(null)} compact className="rounded-lg" />
                  <RunButton
                    onClick={handleGenerateImage}
                    disabled={isLoading || uploadedImages.length === 0 || !message.trim()}
                    ready={uploadedImages.length > 0 && !!message.trim()}
                    className="bg-blue-600 text-white hover:bg-blue-500"
                  >
                    {isLoading ? (
                      <>
                        <Loader size={16} className="animate-spin" />
                        Generating...
                      </>
                    ) : (
                      <>
                        <Sparkles size={16} />
                        Generate
                      </>
                    )}
                  </RunButton>
                  <p className="flex items-center justify-center gap-1.5 text-[11px] text-zinc-500">
                    <Zap size={11} className="text-amber-400" aria-hidden />
                    <span className="font-semibold text-amber-400">40 credits</span> per image
                  </p>
                </>
              }
            >
              <ImageModelPicker
                models={models}
                value={selectedModel.id}
                onChange={(id) => setSelectedModel(models.find((model) => model.id === id) ?? DEFAULT_CHAT_MODEL)}
                disabled={isLoading}
              />

              {/* Input images */}
              <Field label="Input images" htmlFor="chat-upload">
                <div
                  className={cn(
                    FIELD_BOX,
                    'relative flex flex-col items-center justify-center text-center',
                    uploadedImages.length > 0 ? 'p-2' : 'cursor-pointer border-dashed border-zinc-700 py-5 hover:border-blue-500'
                  )}
                  onClick={() => fileInputRef.current?.click()}
                >
                  {uploadedImages.length > 0 ? (
                    <div className="grid w-full grid-cols-3 gap-2">
                      {uploadedImages.map((img, idx) => (
                        <div
                          key={idx}
                          className={cn(
                            'group relative flex aspect-square w-full items-center justify-center rounded-md border bg-zinc-950 transition-all duration-200',
                            message.includes(`[${img.tag}]`) ? 'border-blue-500 bg-blue-900/10 ring-2 ring-blue-500/50' : 'border-zinc-800'
                          )}
                        >
                          <img src={img.url} className="max-h-full max-w-full rounded object-contain" alt={`Uploaded ${idx + 1}`} />
                          <button
                            type="button"
                            aria-label="Remove image"
                            onClick={(e) => {
                              e.stopPropagation();
                              setUploadedImages(prev => prev.filter((_, i) => i !== idx));
                            }}
                            className="absolute top-1 right-1 rounded-full bg-red-500/80 p-1 opacity-0 transition-colors group-hover:opacity-100 hover:bg-red-600"
                          >
                            <X size={10} className="text-white" />
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setMessage(prev => prev ? `${prev} [${img.tag}] ` : `[${img.tag}] `);
                            }}
                            className="absolute bottom-1 left-1/2 z-10 -translate-x-1/2 rounded border border-zinc-700 bg-zinc-900/90 px-1.5 py-0.5 font-mono text-[10px] text-blue-400 shadow-lg transition-colors hover:border-blue-500 hover:text-white"
                            title="Click to insert into prompt"
                          >
                            +{img.tag}
                          </button>
                        </div>
                      ))}
                      <div className="flex aspect-square w-full cursor-pointer flex-col items-center justify-center gap-1 rounded-md border border-dashed border-zinc-700 text-zinc-500 transition-colors hover:border-blue-500 hover:text-zinc-300">
                        <Plus size={16} aria-hidden />
                        <span className="text-[10px] font-semibold">Add</span>
                      </div>
                    </div>
                  ) : (
                    <>
                      <Upload size={18} className="mb-1.5 text-zinc-500" aria-hidden />
                      <span className="text-sm font-medium text-zinc-300">Click to upload image(s)</span>
                    </>
                  )}
                </div>
                <input
                  id="chat-upload"
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  multiple
                  onChange={handleFileUpload}
                  className="hidden"
                />
              </Field>

              <Field label="Prompt">
                <div className={cn(FIELD_BOX, 'h-28 overflow-hidden focus-within:border-zinc-600')}>
                  <HighlightTextarea
                    value={message}
                    onChange={(e) => setMessage(e.target.value)}
                    tags={uploadedImages.map((img) => img.tag)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
                        e.preventDefault();
                        handleGenerateImage();
                      }
                    }}
                    title="Prompt"
                    aria-label="Prompt"
                    placeholder="Describe how you want this image edited. For example: remove the background..."
                    rows={4}
                    className="h-full w-full"
                  />
                </div>
              </Field>

              <FieldGroup>
                <div className="grid grid-cols-2 gap-2">
                  <Field label="Size" htmlFor="chat-size">
                    <SelectField
                      id="chat-size"
                      value={sizePreset}
                      onChange={setSizePreset}
                      options={Object.keys(sizePresetToAspectRatio)}
                    />
                  </Field>
                  <Field label="Images" id="chat-count">
                    <Stepper labelledBy="chat-count" value={numImages} min={1} max={8} onChange={setNumImages} />
                  </Field>
                </div>
                {selectedModel.id === 'nanobanana2' && (
                  <Field label="Resolution" id="chat-resolution">
                    <Segmented labelledBy="chat-resolution" options={['1K', '2K', '4K']} value={resolution} onChange={setResolution} />
                  </Field>
                )}
              </FieldGroup>
            </ControlsCard>

            {/* Right Panel - Output Preview & History */}
            <div className="xl:col-span-8 flex flex-col gap-4">
              {/* Output Preview Display */}
              <div className="w-full h-100 border border-zinc-800 rounded-2xl relative flex flex-col items-center justify-center p-1 bg-zinc-950/50">
                {isLoading && (
                  <ResultSkeleton ratio={sizePreset} label="Generating output..." className="h-full max-w-full" />
                )}

                {!isLoading && generatedImages.length === 0 && (
                  <div className="flex flex-col items-center text-center space-y-5 max-w-sm">
                    <div className="relative">
                      <div className="w-24 h-24 rounded-full bg-zinc-900 flex items-center justify-center border border-zinc-800">
                        <ImageIcon size={32} className="text-zinc-600" />
                      </div>
                      <div className="absolute -top-1 -right-1 w-7 h-7 bg-zinc-800 rounded-full flex items-center justify-center border border-zinc-700">
                        <Sparkles size={14} className="text-zinc-400" />
                      </div>
                    </div>

                    <div className="space-y-2">
                      <h3 className="text-lg font-bold text-white">Output Preview</h3>
                      <p className="text-sm text-zinc-400">Your edited images will appear here once generated.</p>
                    </div>
                  </div>
                )}

                {!isLoading && generatedImages.length > 0 && (
                  <div className="w-full h-full flex flex-col items-center justify-between p-2">
                    {/* Main Image View with Hover Actions */}
                    <div className="relative group flex-1 w-full flex items-center justify-center min-h-0">
                      <button
                        type="button"
                        onClick={() => openPreview('generated', activePreviewIndex)}
                        aria-label="Open the result full size"
                        className="flex h-full w-full items-center justify-center rounded-xl focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
                      >
                        <img
                          src={showOriginal && uploadedImages[0] ? uploadedImages[0].url : generatedImages[activePreviewIndex]}
                          alt={lastPrompt ? `Edit: ${lastPrompt}` : 'Edited image'}
                          className="max-h-full max-w-full object-contain rounded-xl border border-zinc-700 shadow-2xl transition-all"
                        />
                      </button>

                      {/* Floating Action Bar */}
                      <div className="absolute top-4 right-4 flex flex-col gap-2 opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 transition-opacity duration-200">
                        <button
                          type="button"
                          title="Download"
                          aria-label="Download the result"
                          className="p-2.5 bg-zinc-900/80 hover:bg-zinc-800 text-white rounded-lg border border-zinc-700 backdrop-blur-md shadow-lg transition-colors"
                          onClick={() => {
                            const url = generatedImages[activePreviewIndex];
                            void downloadImage(url, downloadFileName({ tool: 'chat-edit', model: selectedModel.name, url, index: activePreviewIndex }));
                          }}
                        >
                          <Download size={16} />
                        </button>
                        <button
                          type="button"
                          title="View full size"
                          aria-label="Open the result full size"
                          className="p-2.5 bg-zinc-900/80 hover:bg-zinc-800 text-white rounded-lg border border-zinc-700 backdrop-blur-md shadow-lg transition-colors"
                          onClick={() => openPreview('generated', activePreviewIndex)}
                        >
                          <Maximize2 size={16} />
                        </button>
                      </div>

                      {/* Compare Toggle */}
                      {uploadedImages.length > 0 && (
                        <button
                          type="button"
                          className="absolute top-4 left-4 px-3 py-1.5 bg-zinc-900/80 hover:bg-zinc-800 text-xs font-semibold text-white rounded-lg border border-zinc-700 backdrop-blur-md opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 transition-opacity"
                          onPointerDown={() => setShowOriginal(true)}
                          onPointerUp={() => setShowOriginal(false)}
                          onPointerLeave={() => setShowOriginal(false)}
                          onKeyDown={(e) => { if (e.key === ' ' || e.key === 'Enter') setShowOriginal(true); }}
                          onKeyUp={() => setShowOriginal(false)}
                          onBlur={() => setShowOriginal(false)}
                        >
                          {showOriginal ? 'Original' : 'Hold to View Original'}
                        </button>
                      )}
                    </div>

                    {/* Multi-image Thumbnail Row */}
                    {generatedImages.length > 1 && (
                      <div className="flex items-center gap-2 mt-4 px-4 overflow-x-auto w-full justify-center">
                        {generatedImages.map((img, idx) => (
                          <img
                            key={idx}
                            src={img}
                            alt={`Generation ${idx + 1}`}
                            className={cn(
                              "w-12 h-12 rounded-lg object-cover cursor-pointer transition-all border-2",
                              idx === activePreviewIndex 
                                ? "border-blue-500 shadow-[0_0_10px_rgba(59,130,246,0.5)]" 
                                : "border-zinc-700 hover:border-zinc-500 opacity-60 hover:opacity-100"
                            )}
                            onClick={() => setActivePreviewIndex(idx)}
                          />
                        ))}
                      </div>
                    )}

                    <div className="flex items-center gap-2 text-green-400 text-sm bg-green-900/20 px-3 py-1.5 rounded-full border border-green-800/30 mt-4 shrink-0">
                      <CheckCircle size={16} />
                      Successfully generated {generatedImages.length} image(s)!
                    </div>
                  </div>
                )}
              </div>

              {/* Editing History Section */}
                  <div className="mt-4">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-3">
                        {/* New Image Card */}
                        <div className="w-16 h-16 rounded-lg border border-zinc-700 bg-zinc-900 flex flex-col items-center justify-center gap-1 cursor-pointer hover:border-zinc-500 transition-colors"
                          onClick={() => fileInputRef.current?.click()}
                        >
                          <Plus size={16} className="text-zinc-400" />
                          <span className="text-[10px] text-zinc-500">New Image</span>
                        </div>

                        {/* Uploaded thumbnails */}
                        {uploadedImages.map((img, idx) => (
                          <div 
                            key={`up-${idx}`} 
                            className="relative cursor-pointer transition-transform hover:scale-105"
                            onClick={() => openPreview('uploaded', idx)}
                          >
                            <img
                              src={img.url}
                              alt="Uploaded"
                              className="w-16 h-16 rounded-lg object-cover border border-zinc-700 hover:border-blue-500"
                            />
                            <span className="absolute -bottom-1 left-1/2 -translate-x-1/2 text-[9px] text-zinc-400 bg-zinc-900 px-1 rounded pointer-events-none">Uploaded</span>
                          </div>
                        ))}

                        {/* Generated thumbnails */}
                        {generatedImages.map((img, idx) => (
                          <div 
                            key={`gen-${idx}`} 
                            className="relative cursor-pointer transition-transform hover:scale-105"
                            onClick={() => openPreview('generated', idx)}
                          >
                            <img
                              src={img}
                              alt={`Generated ${idx + 1}`}
                              className="w-16 h-16 rounded-lg object-cover border border-zinc-700 hover:border-blue-500 transition-colors"
                            />
                          </div>
                        ))}
                      </div>

                      {/* Editing History Link */}
                      <Link
                        href="#"
                        className="text-sm text-zinc-400 hover:text-white flex items-center gap-1 transition-colors"
                      >
                        Editing History
                        <ArrowRight size={14} />
                      </Link>
                    </div>
                  </div>
            </div>
          </div>

          {/* Chat History Messages */}
            {chatHistory.length > 0 && (
              <div className="xl:col-span-12 max-h-48 overflow-y-auto space-y-2 bg-zinc-900/50 rounded-xl p-4 border border-zinc-800">
                <AnimatePresence>
                  {chatHistory.map((msg, idx) => (
                    <motion.div
                      key={idx}
                      initial={{ opacity: 0, y: 10 }}
                      animate={{ opacity: 1, y: 0 }}
                      className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
                    >
                      <div className={`max-w-xs px-4 py-2 rounded-lg ${
                        msg.role === 'user'
                          ? 'bg-blue-600 text-white'
                          : 'bg-zinc-800 text-zinc-200'
                      }`}>
                        <p className="text-sm">{msg.content}</p>
                      </div>
                    </motion.div>
                  ))}
                </AnimatePresence>
              </div>
            )}

          <ImagePreviewModal
            isOpen={previewOpen}
            onClose={() => setPreviewOpen(false)}
            images={previewImages}
            selectedIndex={previewIndex}
            onNavigate={(index) => setPreviewIndex(index)}
            showToolActions
            tool="chat-edit"
          />
        </div>
      </div>
  );
}
