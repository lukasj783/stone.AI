"use client";

import React, { useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import type { MusicVideoReference, PlanContent, ReferenceKind, ShotPlan } from '@/lib/api/music-video';
import { nameKey, renamedInShots, type PlannedEntity } from '@/lib/workspace/shot-plan';
import { EditableText } from './EditableText';

type Group = 'characters' | 'places' | 'objects';

const GROUPS: { id: Group; title: string; noun: string; kind: ReferenceKind }[] = [
  { id: 'characters', title: 'People', noun: 'person', kind: 'character' },
  { id: 'places', title: 'Places', noun: 'place', kind: 'location' },
  { id: 'objects', title: 'Objects', noun: 'object', kind: 'object' },
];
const MAX_IN_GROUP = 20;

interface PlanEntitiesProps {
  plan: ShotPlan;
  references: MusicVideoReference[];
  disabled: boolean;
  onChange: (edits: Partial<PlanContent>) => void;
}

/** Everyone and everything the shots use. Names link them to the shots and to the Song page's pictures. */
export const PlanEntities = React.memo(function PlanEntities({ plan, references, disabled, onChange }: PlanEntitiesProps) {
  return (
    <div className="grid gap-5 lg:grid-cols-3">
      {GROUPS.map((group) => {
        const entities: PlannedEntity[] = plan[group.id];
        const isTaken = (name: string, except?: string) => entities.some((entity) => entity.name !== except && nameKey(entity.name) === nameKey(name));
        // The role of a character travels along in `entity`.
        const replace = (next: PlannedEntity[], shots = plan.shots) => onChange({ [group.id]: next, ...(shots === plan.shots ? {} : { shots }) });
        return (
          <section key={group.id}>
            <h2 className="text-sm font-semibold text-zinc-100">{group.title}</h2>
            <ul className="mt-2 space-y-3">
              {entities.map((entity, index) => {
                const picture = references.find((reference) => reference.kind === group.kind && nameKey(reference.name) === nameKey(entity.name));
                const uses = plan.shots.filter((shot) => (group.id === 'places' ? shot.place === entity.name : shot[group.id].includes(entity.name))).length;
                const update = (changes: Partial<PlannedEntity>, shots = plan.shots) => replace(entities.map((item, i) => (i === index ? { ...item, ...changes } : item)), shots);
                return (
                  <li key={entity.name} className="border-t border-zinc-800 pt-3">
                    <div className="mb-2 flex items-center gap-2">
                      {/* eslint-disable-next-line @next/next/no-img-element -- user uploads on any storage host */}
                      {picture && <img src={picture.url} alt="" title="Your picture from the Song page" className="h-9 w-9 shrink-0 rounded-md object-cover" />}
                      <NameField
                        noun={group.noun}
                        name={entity.name}
                        disabled={disabled}
                        isTaken={(name) => isTaken(name, entity.name)}
                        onRename={(name) => update({ name }, renamedInShots(plan.shots, group.id, entity.name, name))}
                      />
                      <span className="shrink-0 text-xs tabular-nums text-zinc-500">{uses} shot{uses === 1 ? '' : 's'}</span>
                      <button
                        type="button"
                        disabled={disabled}
                        aria-label={`Remove ${entity.name}`}
                        title={uses ? `Remove, also from ${uses} shot${uses === 1 ? '' : 's'}` : 'Remove'}
                        onClick={() => replace(entities.filter((_, i) => i !== index))}
                        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-zinc-500 hover:bg-zinc-800 hover:text-rose-300 disabled:opacity-30"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                    <EditableText
                      label={`Description of ${entity.name}`}
                      hideLabel
                      value={entity.description}
                      rows={3}
                      disabled={disabled}
                      canBeEmpty
                      placeholder={group.id === 'characters' ? 'Age, build, hair and clothes' : group.id === 'places' ? 'What it looks like, and the time of day' : 'Shape, colour and material'}
                      onSave={(description) => update({ description })}
                    />
                  </li>
                );
              })}
            </ul>
            {entities.length < MAX_IN_GROUP && (
              <AddEntity noun={group.noun} disabled={disabled} isTaken={isTaken} onAdd={(name) => replace([...entities, { name, description: '', ...(group.id === 'characters' ? { role: 'supporting' } : {}) }])} />
            )}
          </section>
        );
      })}
    </div>
  );
});

interface NameFieldProps {
  noun: string;
  name: string;
  disabled: boolean;
  isTaken: (name: string) => boolean;
  onRename: (name: string) => void;
}

/** A name that saves when it is left; emptied or taken, it goes back to what it was. */
function NameField({ noun, name, disabled, isTaken, onRename }: NameFieldProps) {
  return (
    <input
      defaultValue={name}
      readOnly={disabled}
      maxLength={80}
      aria-label={`Name of this ${noun}`}
      onKeyDown={(event) => { if (event.key === 'Enter') event.currentTarget.blur(); }}
      onBlur={(event) => {
        const next = event.target.value.trim().replace(/\s+/g, ' ');
        if (next === name) return;
        if (!next || isTaken(next)) event.target.value = name;
        else onRename(next);
      }}
      className="h-8 min-w-0 flex-1 rounded-md border border-transparent bg-transparent px-2 text-sm font-semibold text-zinc-100 hover:border-zinc-800 focus:border-violet-500 focus:bg-zinc-950 focus:outline-none"
    />
  );
}

function AddEntity({ noun, disabled, isTaken, onAdd }: { noun: string; disabled: boolean; isTaken: (name: string) => boolean; onAdd: (name: string) => void }) {
  const [name, setName] = useState('');
  const cleaned = name.trim().replace(/\s+/g, ' ');
  return (
    <form
      className="mt-3 flex gap-2 border-t border-zinc-800 pt-3"
      onSubmit={(event) => {
        event.preventDefault();
        if (!cleaned || isTaken(cleaned)) return;
        onAdd(cleaned);
        setName('');
      }}
    >
      <input
        value={name}
        onChange={(event) => setName(event.target.value)}
        maxLength={80}
        disabled={disabled}
        placeholder={`Name of another ${noun}`}
        aria-label={`Name of another ${noun}`}
        className="h-8 min-w-0 flex-1 rounded-md border border-zinc-800 bg-zinc-950 px-2 text-sm text-zinc-200 placeholder:text-zinc-600"
      />
      <button
        type="submit"
        disabled={disabled || !cleaned || isTaken(cleaned)}
        title={cleaned && isTaken(cleaned) ? 'That name is already in the list' : `Add a ${noun}`}
        className="inline-flex h-8 items-center gap-1 rounded-md border border-zinc-700 px-2.5 text-xs font-semibold text-zinc-200 hover:border-zinc-500 disabled:opacity-35"
      >
        <Plus className="h-3.5 w-3.5" />Add
      </button>
    </form>
  );
}
