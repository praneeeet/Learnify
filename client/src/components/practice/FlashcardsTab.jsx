import React, { useState } from 'react';
import { Download, Layers, Play } from 'lucide-react';
import { flashcards } from '../../services/api';
import { Tabs } from '../ui';
import FlashcardReview from './FlashcardReview';
import FlashcardManager from './FlashcardManager';

export default function FlashcardsTab({ options, subjectId, conceptId }) {
  const [view, setView] = useState('review');
  const [createOpen, setCreateOpen] = useState(false);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Tabs value={view} onChange={setView}
          tabs={[{ value: 'review', label: 'Review', icon: Play }, { value: 'manage', label: 'Manage cards', icon: Layers }]} />
        <a href={flashcards.ankiUrl()} download
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700">
          <Download className="w-4 h-4" aria-hidden /> Export to Anki
        </a>
      </div>
      {view === 'review' ? (
        <FlashcardReview subjectId={subjectId} conceptId={conceptId}
          onManage={() => setView('manage')}
          onCreate={() => { setView('manage'); setCreateOpen(true); }} />
      ) : (
        <FlashcardManager options={options} subjectId={subjectId} conceptId={conceptId}
          createOpen={createOpen} onCreateClose={() => setCreateOpen(false)} />
      )}
    </div>
  );
}
