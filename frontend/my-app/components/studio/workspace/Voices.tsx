"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, AudioLines, CheckCircle2, Copy, Mic2, Play, RefreshCw, Sparkles, Square, Users, Wand2, X } from 'lucide-react';
import {
  type AudioLine,
  type AudioOverview,
  type ClonedVoice,
  type SavedDesignedVoice,
  type SceneAudio,
  type VoiceOption,
  generateSceneAudio,
  getAudioOverview,
  getSceneAudio,
  listVoices,
  setCharacterVoice,
  updateAudioSettings,
} from '@/lib/api/audio';
import { CloneVoiceForm } from '@/components/audio/CloneVoiceForm';
import { DesignVoiceForm } from '@/components/audio/DesignVoiceForm';
import { NARRATOR_GAP_ID, castReadiness } from '@/components/audio/castReadiness';
import { GenerateAllSpeechDialog, SpeechBatchProgress } from '@/components/audio/GenerateAllSpeech';
import { LANGUAGES, TaggedText, errorText } from '@/components/audio/shared';
import { useSpeechBatch } from '@/components/audio/useSpeechBatch';
import { useVoicePreview } from '@/components/audio/useVoicePreview';
import { VoiceCombobox } from '@/components/audio/VoiceCombobox';
import { VoiceSceneSelect } from '@/components/audio/VoiceSceneSelect';
import type { SceneActivity } from '@/components/studio/workspace/StoryboardSceneSelect';
import { loadStoryboardSceneOverview } from '@/lib/storyboardSceneOverview';
import { ErrorBanner } from '@/components/ui/ErrorBanner';
import type { SpeechBatch } from '@/lib/api/speech-batches';

interface VoicesProps { projectId: string | null; }

const KIND_LABEL: Record<AudioLine['kind'], string> = { dialogue: 'Dialogue', narration: 'Narration', action: 'Action (narrated)' };

export function Voices({ projectId }: VoicesProps) {
  const [overview, setOverview] = useState<AudioOverview | null>(null);
  const [voices, setVoices] = useState<VoiceOption[]>([]);
  const [selectedSceneId, setSelectedSceneId] = useState<string | null>(null);
  const [sceneAudio, setSceneAudio] = useState<SceneAudio | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [isSceneLoading, setIsSceneLoading] = useState(false);
  const [generating, setGenerating] = useState<'scene' | string | null>(null);
  const [savingId, setSavingId] = useState<string | null>(null);
  const [playingIndex, setPlayingIndex] = useState<number | null>(null);
  const [error, setError] = useState<string | Error | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  // Which clone form is open: null = closed; assignTo/name prefill it (e.g. from a cast row).
  const [cloneForm, setCloneForm] = useState<{ key: number; assignTo: string | null; name: string } | null>(null);
  const [designForm, setDesignForm] = useState<{ key: number; assignTo: string | null } | null>(null);
  const sceneAudioRef = useRef<HTMLAudioElement | null>(null);
  const preview = useVoicePreview(setError);

  const loadOverview = useCallback(async () => {
    if (!projectId) return;
    setIsLoading(true);
    setError(null);
    try {
      const loaded = await getAudioOverview(projectId);
      setOverview(loaded);
      setSelectedSceneId((current) => (current && loaded.scenes.some((scene) => scene.id === current)
        ? current
        : loaded.scenes.find((scene) => scene.line_count > 0)?.id ?? loaded.scenes[0]?.id ?? null));
      if (loaded.configured) setVoices(await listVoices());
    } catch (reason) {
      setError(errorText(reason, 'Failed to load the audio cast.'));
    } finally {
      setIsLoading(false);
    }
  }, [projectId]);

  const loadScene = useCallback(async () => {
    if (!projectId || !selectedSceneId) { setSceneAudio(null); return; }
    setIsSceneLoading(true);
    try {
      setSceneAudio(await getSceneAudio(projectId, selectedSceneId));
    } catch (reason) {
      setError(errorText(reason, 'Failed to load the scene lines.'));
    } finally {
      setIsSceneLoading(false);
    }
  }, [projectId, selectedSceneId]);

  useEffect(() => { void loadOverview(); }, [loadOverview]);
  useEffect(() => { void loadScene(); }, [loadScene]);

  // The scene picker shows each scene's first storyboard frame, when it has one.
  const [thumbnails, setThumbnails] = useState<Record<string, string>>({});
  useEffect(() => {
    if (!projectId) return;
    let cancelled = false;
    loadStoryboardSceneOverview(projectId)
      .then((scenes) => {
        if (cancelled) return;
        setThumbnails(Object.fromEntries(scenes.flatMap((scene) => (scene.thumbnailUrl ? [[scene.id, scene.thumbnailUrl]] : []))));
      })
      .catch(() => undefined); // thumbnails are a nicety: the picker works without them
    return () => { cancelled = true; };
  }, [projectId]);

  // "Generate speech for all scenes at once": as lines finish, refresh the per-scene counts and the open scene.
  const [showAllDialog, setShowAllDialog] = useState(false);
  // Shown when "Generate speech for all scenes at once" is clicked while some speaking characters have no voice.
  const [showVoiceGaps, setShowVoiceGaps] = useState(false);
  const lastFinished = useRef<string | null>(null);
  const reportBatchError = useCallback((reason: Error | string) => setError(reason), []);
  const refreshFromBatch = useCallback((batch: SpeechBatch) => {
    const finished = `${batch.batch_id}:${batch.completed_lines}:${batch.status}`;
    if (finished === lastFinished.current) return;
    const first = lastFinished.current === null;
    lastFinished.current = finished;
    if (first && batch.completed_lines === 0) return;
    if (projectId) void getAudioOverview(projectId).then(setOverview).catch(() => undefined);
    if (projectId && selectedSceneId && batch.scenes.some((scene) => scene.scene_id === selectedSceneId)) {
      void getSceneAudio(projectId, selectedSceneId).then(setSceneAudio).catch(() => undefined);
    }
  }, [projectId, selectedSceneId]);
  const speechBatch = useSpeechBatch(projectId, reportBatchError, refreshFromBatch);
  const startAll = async () => {
    stopScene();
    setError(null);
    if (await speechBatch.start()) setShowAllDialog(false);
  };
  useEffect(() => () => { sceneAudioRef.current?.pause(); }, []);

  const voicedLines = useMemo(() => (sceneAudio?.lines ?? []).filter((line) => line.audio_url), [sceneAudio]);

  // Who speaks with each voice (the narrator included), so a picker can say a voice is already taken.
  const voiceUsers = useMemo(() => {
    const users: Record<string, { id: string; name: string }[]> = {};
    const add = (voiceId: string | null, id: string, name: string) => { if (voiceId) (users[voiceId] ??= []).push({ id, name }); };
    if (overview) {
      add(overview.narrator_voice_id, NARRATOR_GAP_ID, 'Narrator');
      for (const member of overview.cast) add(member.voice_id, member.character_id, member.name);
    }
    return users;
  }, [overview]);
  const usedByOthers = (selfId: string) => {
    const others: Record<string, string[]> = {};
    for (const [voiceId, users] of Object.entries(voiceUsers)) {
      const names = users.filter((user) => user.id !== selfId).map((user) => user.name);
      if (names.length > 0) others[voiceId] = names;
    }
    return others;
  };
  const sharedWith = (voiceId: string | null, usedBy: Record<string, string[]>) => (voiceId && usedBy[voiceId]?.length
    ? <p className="mt-1 flex items-center gap-1 text-[11px] text-amber-300"><Users className="h-3 w-3 shrink-0" aria-hidden />Same voice as {usedBy[voiceId].join(', ')}</p>
    : null);

  const stopScene = () => { sceneAudioRef.current?.pause(); sceneAudioRef.current = null; setPlayingIndex(null); };
  const playSceneFrom = (index: number) => {
    const line = voicedLines[index];
    if (!line?.audio_url) { stopScene(); return; }
    sceneAudioRef.current?.pause();
    const player = new Audio(line.audio_url);
    player.onended = () => playSceneFrom(index + 1);
    sceneAudioRef.current = player;
    setPlayingIndex(index);
    void player.play().catch(() => { setError('The browser blocked audio playback.'); stopScene(); });
  };

  const saveSettings = async (update: Parameters<typeof updateAudioSettings>[1]) => {
    if (!projectId) return;
    setSavingId('settings');
    setError(null);
    try {
      await updateAudioSettings(projectId, update);
      await Promise.all([loadOverview(), loadScene()]);
    } catch (reason) {
      setError(errorText(reason, 'Failed to save audio settings.'));
    } finally {
      setSavingId(null);
    }
  };

  const assignVoice = async (characterId: string, voice: VoiceOption | null) => {
    if (!projectId) return;
    setSavingId(characterId);
    setError(null);
    try {
      await setCharacterVoice(projectId, characterId, voice);
      setOverview((current) => current && {
        ...current,
        cast: current.cast.map((member) => (member.character_id === characterId
          ? { ...member, voice_id: voice?.voice_id ?? null, voice_name: voice?.name ?? null }
          : member)),
      });
      await loadScene();
    } catch (reason) {
      setError(errorText(reason, 'Failed to save the character voice.'));
    } finally {
      setSavingId(null);
    }
  };

  const generate = async (blockId?: string) => {
    if (!projectId || !selectedSceneId) return;
    stopScene();
    setGenerating(blockId ?? 'scene');
    setError(null);
    try {
      const result = await generateSceneAudio(projectId, selectedSceneId, blockId ? [blockId] : undefined);
      setSceneAudio(result);
      if (result.failed) setError(`${result.failed} line${result.failed === 1 ? '' : 's'} failed; see the error on each line and try again.`);
      void getAudioOverview(projectId).then(setOverview).catch(() => undefined);
    } catch (reason) {
      setError(errorText(reason, 'Audio generation failed.'));
    } finally {
      setGenerating(null);
    }
  };

  // One voice-making form at a time.
  const openCloneForm = (assignTo: string | null, name: string) => { setDesignForm(null); setCloneForm({ key: Date.now(), assignTo, name }); };
  const openDesignForm = (assignTo: string | null) => { setCloneForm(null); setDesignForm({ key: Date.now(), assignTo }); };
  const targetName = (assignedTo: string | null) => (assignedTo === 'narrator' ? 'the narrator'
    : overview?.cast.find((member) => member.character_id === assignedTo)?.name);

  const handleDesigned = async (voice: SavedDesignedVoice) => {
    setDesignForm(null);
    const target = targetName(voice.assigned_to);
    setNotice(`Designed "${voice.name}"${target ? ` and gave it to ${target}` : ' and added it to your ElevenLabs voices'}.`);
    await Promise.all([loadOverview(), loadScene()]);
  };

  const handleCloned = async (voice: ClonedVoice) => {
    setCloneForm(null);
    const target = targetName(voice.assigned_to);
    setNotice(`Cloned "${voice.name}"${target ? ` and gave it to ${target}` : ' and added it to your ElevenLabs voices'}.${voice.requires_verification
      ? ' ElevenLabs needs the speaker to verify it before it can speak: on elevenlabs.io open My Voices, select the voice and follow the verification step.'
      : ''}`);
    await Promise.all([loadOverview(), loadScene()]);
  };

  if (!projectId) return <div className="flex h-full items-center justify-center text-sm text-zinc-500">Loading project...</div>;

  const selectedScene = overview?.scenes.find((scene) => scene.id === selectedSceneId) ?? null;
  const missing = sceneAudio?.missing_voices ?? [];
  // A running batch already uses every ElevenLabs slot the plan allows.
  const busy = generating !== null || speechBatch.active;
  const sceneTitle = (sceneId: string) => {
    const index = overview?.scenes.findIndex((scene) => scene.id === sceneId) ?? -1;
    return index >= 0 && overview ? `Scene ${index + 1}` : 'A scene';
  };
  const speakingCast = overview?.cast.filter((member) => member.line_count > 0) ?? [];
  const silentCast = overview?.cast.filter((member) => member.line_count === 0) ?? [];
  // Every voice the script uses must be set before all scenes are spoken at once.
  const readiness = overview ? castReadiness(overview) : null;
  const guideVoices = showVoiceGaps && readiness !== null && !readiness.ready;
  const needsVoice = (id: string) => guideVoices && readiness.missing.some((gap) => gap.id === id);
  const openGenerateAll = () => {
    if (readiness && !readiness.ready) { setShowVoiceGaps(true); return; }
    setShowVoiceGaps(false);
    setShowAllDialog(true);
  };
  // Scene picker badges: what a running batch (or this page) is speaking, and lines that failed.
  const sceneActivity: Record<string, SceneActivity> = {};
  const failedLines: Record<string, number> = {};
  for (const scene of speechBatch.batch?.scenes ?? []) {
    const finished = scene.completed_lines + scene.failed_lines;
    if (speechBatch.active && finished < scene.total_lines) sceneActivity[scene.scene_id] = finished === 0 ? 'queued' : 'generating';
    if (!speechBatch.active && scene.failed_lines > 0) failedLines[scene.scene_id] = scene.failed_lines;
  }
  if (generating !== null && selectedSceneId) sceneActivity[selectedSceneId] = 'generating';
  const narratorUsedBy = usedByOthers(NARRATOR_GAP_ID);
  const showVoiceRow = (id: string) => document.getElementById(`voice-row-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });

  return <div className="h-full overflow-auto px-6 py-7 lg:px-8"><div className="mx-auto max-w-7xl">
    <header className="mb-6 flex flex-wrap items-start justify-between gap-4 border-b border-zinc-800 pb-5">
      <div>
        <div className="flex items-center gap-2.5"><Mic2 className="h-5 w-5 text-violet-400" /><h1 className="text-xl font-bold text-zinc-100">Voices</h1></div>
        <p className="mt-1 text-sm text-zinc-500">
          Narration and character dialogue with ElevenLabs{overview ? <> (<span className="font-mono text-zinc-400">{overview.model}</span>)</> : null}. Parentheticals become audio tags such as <span className="font-mono text-violet-300">[whispers]</span>.
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" onClick={() => void loadOverview()} disabled={isLoading} className="inline-flex h-9 items-center gap-2 rounded-md border border-zinc-700 bg-zinc-900 px-3 text-xs font-semibold text-zinc-300">
          <RefreshCw className={`h-3.5 w-3.5 ${isLoading ? 'animate-spin' : ''}`} />Refresh
        </button>
        {readiness && readiness.needed > 0 && <span
          className={`inline-flex h-9 items-center gap-1.5 rounded-md border px-2.5 text-[11px] font-semibold ${readiness.ready
            ? 'border-emerald-500/30 text-emerald-300' : 'border-amber-500/30 text-amber-300'}`}
          title={readiness.ready ? 'Every speaking character has a voice' : 'Speaking characters with a voice'}>
          {readiness.ready ? <CheckCircle2 className="h-3.5 w-3.5" /> : <AlertTriangle className="h-3.5 w-3.5" />}
          Voices {readiness.voiced}/{readiness.needed}
        </span>}
        <button type="button" onClick={openGenerateAll} disabled={!overview?.configured || busy || !overview?.scenes.length}
          title={readiness && !readiness.ready
            ? 'Give every speaking character a voice first'
            : "Speak every scene's lines in the background, skipping lines that are already up to date"}
          className="inline-flex h-9 items-center gap-2 rounded-md bg-violet-600 px-3 text-xs font-semibold text-white disabled:bg-zinc-800 disabled:text-zinc-500">
          <AudioLines className="h-3.5 w-3.5" />Generate speech for all scenes at once
        </button>
      </div>
    </header>

    {showVoiceGaps && readiness && (guideVoices ? (
      <section role="alert" className="mb-5 flex items-start gap-3 rounded-md border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-amber-100">
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />
        <div className="min-w-0 flex-1 space-y-2">
          <p className="font-semibold">Give every speaking character a voice before generating speech for all scenes</p>
          <p className="text-xs leading-5 text-amber-200/80">
            All scenes are spoken at once, so each speaker needs their voice first. That way every character sounds the same in every scene.
          </p>
          {readiness.missing.length > 0 && <div className="flex flex-wrap items-center gap-1.5 text-xs">
            <span className="text-amber-200/80">Still needs a voice:</span>
            {readiness.missing.map((gap) => <button key={gap.id} type="button" onClick={() => showVoiceRow(gap.id)}
              className="rounded border border-amber-400/40 bg-amber-500/10 px-2 py-0.5 font-semibold text-amber-100 hover:bg-amber-500/20">{gap.name}</button>)}
          </div>}
          {readiness.missing.length > 0 && <p className="text-xs leading-5 text-amber-200/80">
            For each one, choose a voice from the list, or use <Sparkles className="inline h-3 w-3" /> Design (made from the character&apos;s profile) or <Copy className="inline h-3 w-3" /> Clone (from recordings) next to the name.
          </p>}
          {readiness.unmatched.length > 0 && <p className="text-xs leading-5 text-amber-200/80">
            <span className="font-semibold text-amber-100">{readiness.unmatched.join(', ')}</span> {readiness.unmatched.length === 1 ? 'speaks' : 'speak'} in the script but {readiness.unmatched.length === 1 ? 'has' : 'have'} no character profile. Extract characters on the Characters page, then give {readiness.unmatched.length === 1 ? 'them a voice' : 'each a voice'} here.
          </p>}
        </div>
        <button type="button" onClick={() => setShowVoiceGaps(false)} aria-label="Dismiss" className="text-amber-300 hover:text-amber-100"><X className="h-4 w-4" /></button>
      </section>
    ) : (
      <section className="mb-5 flex items-center gap-3 rounded-md border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-200">
        <CheckCircle2 className="h-4 w-4 shrink-0" />
        <span className="flex-1">Every speaking character has a voice. You can generate speech for all scenes now.</span>
        <button type="button" onClick={openGenerateAll} disabled={busy} className="inline-flex h-8 items-center gap-2 rounded-md bg-violet-600 px-3 text-xs font-semibold text-white disabled:opacity-50">
          <AudioLines className="h-3.5 w-3.5" />Generate speech for all scenes at once
        </button>
        <button type="button" onClick={() => setShowVoiceGaps(false)} aria-label="Dismiss"><X className="h-4 w-4" /></button>
      </section>
    ))}

    {showAllDialog && <GenerateAllSpeechDialog projectId={projectId} isStarting={speechBatch.isBusy}
      onCancel={() => setShowAllDialog(false)} onConfirm={() => void startAll()} />}
    {speechBatch.batch && <SpeechBatchProgress batch={speechBatch.batch} isBusy={speechBatch.isBusy} sceneTitle={sceneTitle}
      onCancel={() => void speechBatch.cancel()} onRetryFailed={() => void speechBatch.retryFailed()} onDismiss={speechBatch.dismiss} />}

    <ErrorBanner error={error} onDismiss={() => setError(null)} className="mb-5 rounded-md" />
    {notice && <div className="mb-5 flex items-start gap-2 rounded-md border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-200">
      <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" /><span className="flex-1">{notice}</span>
      <button type="button" onClick={() => setNotice(null)} aria-label="Dismiss"><X className="h-4 w-4" /></button>
    </div>}
    {overview && !overview.configured && <div className="mb-5 rounded-md border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-amber-200">
      ElevenLabs is not connected. Add <span className="font-mono">ELEVENLABS_API_KEY=...</span> to <span className="font-mono">backend/.env</span> and restart the API.
    </div>}

    {isLoading && !overview ? <div className="flex min-h-72 items-center justify-center gap-3 text-sm text-zinc-500"><RefreshCw className="h-5 w-5 animate-spin" />Loading voices...</div> : overview && <div className="grid gap-6 xl:grid-cols-[24rem_minmax(0,1fr)]">
      <aside className="space-y-6">
        <section id={`voice-row-${NARRATOR_GAP_ID}`} className={`border bg-zinc-950 p-4 ${needsVoice(NARRATOR_GAP_ID) ? 'border-amber-500/60 ring-1 ring-amber-500/40' : 'border-zinc-800'}`}>
          <h2 className="text-xs font-semibold uppercase tracking-wide text-zinc-500">Narration</h2>
          {needsVoice(NARRATOR_GAP_ID) && <p className="mt-2 text-[11px] text-amber-300">The narrator reads {overview.narrator_line_count} line{overview.narrator_line_count === 1 ? '' : 's'}: choose, design or clone a narrator voice.</p>}
          <label className="mt-3 block text-xs text-zinc-400">Narrator voice
            <span className="ml-1 text-zinc-600">({overview.narrator_line_count} unattributed line{overview.narrator_line_count === 1 ? '' : 's'})</span>
          </label>
          <div className="mt-1 flex gap-2">
            <VoiceCombobox voices={voices} voiceId={overview.narrator_voice_id} voiceName={overview.narrator_voice_name} preview={preview}
              label="Narrator voice" disabled={!overview.configured || savingId === 'settings'} saving={savingId === 'settings'}
              fit={{ name: 'the narrator', narrator: true }} usedBy={narratorUsedBy} languageCode={overview.language_code}
              onChange={(voice) => void saveSettings({ narrator_voice_id: voice?.voice_id ?? null, narrator_voice_name: voice?.name ?? null })} />
            <button type="button" title="Design a narrator voice" disabled={!overview.configured} onClick={() => openDesignForm('narrator')}
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-zinc-700 text-zinc-400 disabled:opacity-40"><Sparkles className="h-3.5 w-3.5" /></button>
            <button type="button" title="Clone a narrator voice" disabled={!overview.configured} onClick={() => openCloneForm('narrator', 'Narrator')}
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-zinc-700 text-zinc-400 disabled:opacity-40"><Copy className="h-3.5 w-3.5" /></button>
          </div>
          {sharedWith(overview.narrator_voice_id, narratorUsedBy)}
          <label className="mt-3 block text-xs text-zinc-400">Language</label>
          <select value={overview.language_code ?? ''} disabled={savingId === 'settings'} onChange={(event) => void saveSettings({ language_code: event.target.value || null })}
            className="mt-1 h-8 w-full rounded-md border border-zinc-700 bg-zinc-950 px-2 text-xs text-zinc-200">
            {LANGUAGES.map((language) => <option key={language.code} value={language.code}>{language.label}{language.code ? ` (${language.code})` : ''}</option>)}
            {overview.language_code && !LANGUAGES.some((language) => language.code === overview.language_code) && <option value={overview.language_code}>{overview.language_code}</option>}
          </select>
          <label className="mt-3 flex cursor-pointer items-start gap-2 text-xs text-zinc-300">
            <input type="checkbox" checked={overview.narrate_action} disabled={savingId === 'settings'} onChange={(event) => void saveSettings({ narrate_action: event.target.checked })} className="mt-0.5 accent-violet-500" />
            <span>Narrate action lines<span className="block text-[11px] text-zinc-500">The narrator reads the scene description between dialogue, like an audiobook.</span></span>
          </label>
        </section>

        {cloneForm && <CloneVoiceForm key={cloneForm.key} projectId={projectId} cast={overview.cast}
          initialAssignTo={cloneForm.assignTo} initialName={cloneForm.name}
          onClose={() => setCloneForm(null)} onCloned={(voice) => void handleCloned(voice)} />}
        {designForm && <DesignVoiceForm key={designForm.key} projectId={projectId} cast={overview.cast}
          initialAssignTo={designForm.assignTo} onClose={() => setDesignForm(null)} onSaved={(voice) => void handleDesigned(voice)} />}

        <section className="border border-zinc-800 bg-zinc-950 p-4">
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-semibold uppercase tracking-wide text-zinc-500">Cast</h2>
            <div className="flex items-center gap-3">
              <button type="button" onClick={() => openDesignForm(null)} disabled={!overview.configured}
                className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-sky-300 disabled:opacity-40"><Sparkles className="h-3 w-3" />Design</button>
              <button type="button" onClick={() => openCloneForm(null, '')} disabled={!overview.configured}
                className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-violet-300 disabled:opacity-40"><Copy className="h-3 w-3" />Clone</button>
            </div>
          </div>
          {overview.unmatched_speakers.length > 0 && <p className="mt-2 text-[11px] leading-5 text-amber-300">No character profile for {overview.unmatched_speakers.join(', ')}: extract characters on the Characters page to give them a voice.</p>}
          {speakingCast.length === 0 && <p className="mt-3 text-xs text-zinc-500">No character speaks in the script yet.</p>}
          <ul className="mt-3 space-y-3">
            {[...speakingCast, ...silentCast].map((member) => {
              const profile = Object.values(member.voice_profile).filter(Boolean).join(' · ');
              const highlighted = needsVoice(member.character_id);
              const usedBy = usedByOthers(member.character_id);
              return <li key={member.character_id} id={`voice-row-${member.character_id}`}
                className={`${member.line_count === 0 ? 'opacity-60' : ''} ${highlighted ? '-mx-2 rounded-md bg-amber-500/5 px-2 py-1.5 ring-1 ring-amber-500/50' : ''}`}>
                <div className="flex items-baseline justify-between gap-2">
                  <span className="truncate text-sm font-semibold text-zinc-200">{member.name}</span>
                  <span className="flex shrink-0 items-baseline gap-2 text-[11px] text-zinc-500">
                    {member.line_count > 0 && !member.voice_id && <span className="font-semibold text-amber-300">Needs a voice</span>}
                    {member.line_count} line{member.line_count === 1 ? '' : 's'}
                  </span>
                </div>
                {profile && <p className="truncate text-[11px] text-zinc-500" title={profile}>{profile}</p>}
                {member.voice_is_designed && <p className="mt-0.5 text-[10px] uppercase tracking-wide text-sky-300">Designed voice</p>}
                {member.voice_is_clone && <p className="mt-0.5 flex gap-2 text-[10px] uppercase tracking-wide">
                  <span className="text-violet-300">Cloned voice</span>
                  {member.voice_requires_verification && <span className="text-amber-300" title="The speaker must verify this clone on elevenlabs.io (My Voices) before it can speak">Needs verification</span>}
                </p>}
                <div className="mt-1 flex gap-2">
                  <VoiceCombobox voices={voices} voiceId={member.voice_id} voiceName={member.voice_name} preview={preview}
                    label={`Voice for ${member.name}`} disabled={!overview.configured || savingId === member.character_id} saving={savingId === member.character_id}
                    fit={{ name: member.name, profile: member.voice_profile, gender: member.gender, age: member.age }}
                    usedBy={usedBy} languageCode={overview.language_code}
                    onChange={(voice) => void assignVoice(member.character_id, voice)} />
                  <button type="button" title={`Design a voice for ${member.name} from the script`} disabled={!overview.configured} onClick={() => openDesignForm(member.character_id)}
                    className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-zinc-700 text-zinc-400 disabled:opacity-40"><Sparkles className="h-3.5 w-3.5" /></button>
                  <button type="button" title={`Clone a voice for ${member.name}`} disabled={!overview.configured} onClick={() => openCloneForm(member.character_id, member.name)}
                    className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-zinc-700 text-zinc-400 disabled:opacity-40"><Copy className="h-3.5 w-3.5" /></button>
                </div>
                {sharedWith(member.voice_id, usedBy)}
              </li>;
            })}
          </ul>
        </section>
      </aside>

      <section className="min-w-0 border border-zinc-800 bg-zinc-950">
        <div className="flex flex-wrap items-center gap-3 border-b border-zinc-800 p-4">
          <div className="min-w-0 flex-1">
            {overview.scenes.length === 0
              ? <span className="text-sm text-zinc-500">No scenes yet</span>
              : <VoiceSceneSelect scenes={overview.scenes} value={selectedSceneId} disabled={generating !== null}
                thumbnails={thumbnails} sceneActivity={sceneActivity} failedLines={failedLines}
                onChange={(sceneId) => { stopScene(); setSelectedSceneId(sceneId); }} />}
          </div>
          {voicedLines.length > 0 && (playingIndex === null
            ? <button type="button" onClick={() => playSceneFrom(0)} className="inline-flex h-9 items-center gap-2 rounded-md border border-zinc-700 bg-zinc-900 px-3 text-xs font-semibold text-zinc-200"><Play className="h-3.5 w-3.5" />Play scene</button>
            : <button type="button" onClick={stopScene} className="inline-flex h-9 items-center gap-2 rounded-md border border-violet-500/50 bg-violet-500/10 px-3 text-xs font-semibold text-violet-200"><Square className="h-3.5 w-3.5" />Stop</button>)}
          <button type="button" onClick={() => void generate()} disabled={!overview.configured || busy || !sceneAudio?.lines.length || missing.length > 0}
            className="inline-flex h-9 items-center gap-2 rounded-md bg-violet-600 px-3 text-xs font-semibold text-white disabled:bg-zinc-800 disabled:text-zinc-500">
            {generating === 'scene' ? <RefreshCw className="h-3.5 w-3.5 animate-spin" /> : <Wand2 className="h-3.5 w-3.5" />}
            {generating === 'scene' ? 'Generating...' : selectedScene?.generated_count ? 'Regenerate scene' : 'Generate scene audio'}
          </button>
        </div>

        {missing.length > 0 && <div className="border-b border-zinc-800 bg-amber-500/5 px-4 py-2 text-xs text-amber-300">Choose a voice for {missing.join(', ')} before generating.</div>}

        {isSceneLoading && !sceneAudio ? <div className="flex min-h-60 items-center justify-center gap-3 text-sm text-zinc-500"><RefreshCw className="h-4 w-4 animate-spin" />Loading lines...</div>
          : !sceneAudio?.lines.length ? <div className="flex min-h-60 flex-col items-center justify-center px-6 text-center text-sm text-zinc-500"><AudioLines className="mb-3 h-6 w-6 text-zinc-600" />This scene has no narration or dialogue{overview.narrate_action ? '' : '. Turn on "Narrate action lines" to voice its description'}.</div>
          : <ol className="divide-y divide-zinc-800/80">
            {sceneAudio.lines.map((line) => {
              const playIndex = voicedLines.findIndex((voiced) => voiced.block_id === line.block_id);
              const isPlaying = playingIndex !== null && playIndex === playingIndex;
              return <li key={line.block_id} className={`p-4 ${isPlaying ? 'bg-violet-500/5' : ''}`}>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-semibold text-zinc-100">{line.speaker}</span>
                  <span className="rounded border border-zinc-700 px-1.5 py-0.5 text-[10px] uppercase tracking-wide text-zinc-400">{KIND_LABEL[line.kind]}</span>
                  <span className="text-[11px] text-zinc-500">{line.voice_name ?? (line.voice_id ? 'Voice set' : 'No voice')}</span>
                  {line.audio_url && !line.is_stale && <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />}
                  {line.is_stale && <span className="text-[11px] text-amber-300">Script or voice changed: regenerate</span>}
                  <button type="button" onClick={() => void generate(line.block_id)} disabled={!overview.configured || busy || !line.voice_id}
                    className="ml-auto inline-flex h-7 items-center gap-1.5 rounded-md border border-zinc-700 px-2 text-[11px] font-semibold text-zinc-300 disabled:opacity-40">
                    <RefreshCw className={`h-3 w-3 ${generating === line.block_id ? 'animate-spin' : ''}`} />{line.audio_url ? 'Regenerate' : 'Generate'}
                  </button>
                </div>
                <p className="mt-2 text-xs leading-5 text-zinc-500">
                  {line.parentheticals.length > 0 && <span className="italic text-zinc-400">{line.parentheticals.map((p) => (p.startsWith('(') ? p : `(${p})`)).join(' ')} </span>}
                  {line.source_text}
                </p>
                <p className="mt-1 text-sm leading-6 text-zinc-200"><TaggedText text={line.text} /></p>
                {line.dropped_directions.length > 0 && <p className="mt-1 text-[11px] text-zinc-600">Not sent (not about the voice): {line.dropped_directions.join(', ')}</p>}
                {line.error && <p className="mt-1 text-[11px] text-red-300">{line.error}</p>}
                {line.audio_url && <audio controls preload="none" src={line.audio_url} className="mt-2 h-8 w-full max-w-md" />}
              </li>;
            })}
          </ol>}
      </section>
    </div>}
  </div></div>;
}
