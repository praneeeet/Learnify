// Practice hub: flashcards, quiz, Feynman explanations, timed mock exams, written answers.
// Honours ?tab=flashcards|quiz|feynman|mock|answers, ?subject, ?concept, ?material (+ ?question&marks&paperQuestion for answers).
import React from 'react';
import { useSearchParams } from 'react-router-dom';
import { Brain, Layers, ListChecks, Lightbulb, Timer, PenLine, X } from 'lucide-react';
import { PageHeader, Tabs, Badge } from '../components/ui';
import { useStudyOptions } from '../components/practice/useStudyOptions';
import { intParam } from '../components/practice/shared';
import FlashcardsTab from '../components/practice/FlashcardsTab';
import QuizTab from '../components/practice/QuizTab';
import FeynmanTab from '../components/practice/FeynmanTab';
import MockExamTab from '../components/practice/MockExamTab';
import AnswersTab from '../components/practice/AnswersTab';

const TABS = [
  { value: 'flashcards', label: 'Flashcards', icon: Layers },
  { value: 'quiz', label: 'Quiz', icon: ListChecks },
  { value: 'feynman', label: 'Explain it', icon: Lightbulb },
  { value: 'mock', label: 'Mock exam', icon: Timer },
  { value: 'answers', label: 'Written answers', icon: PenLine },
];
const TAB_VALUES = TABS.map(t => t.value);

export default function PracticePage() {
  const [params, setParams] = useSearchParams();
  const tab = TAB_VALUES.includes(params.get('tab')) ? params.get('tab') : 'flashcards';
  const subjectId = intParam(params.get('subject'));
  const conceptId = intParam(params.get('concept'));
  const materialId = intParam(params.get('material'));
  const options = useStudyOptions({ withExams: true });

  const changeTab = value => {
    const next = new URLSearchParams();
    next.set('tab', value);
    // Keep the shared filters; drop tab-specific params (question/marks/paperQuestion)
    for (const k of ['subject', 'concept', 'material']) if (params.get(k)) next.set(k, params.get(k));
    setParams(next);
  };

  const clearFilters = () => setParams(new URLSearchParams({ tab }));

  const concept = conceptId ? options.concepts.find(c => Number(c.id) === conceptId) : null;
  const subject = subjectId ? options.subjects.find(s => Number(s.id) === subjectId) : null;
  const material = materialId ? options.materials.find(m => Number(m.id) === materialId) : null;
  const filterLabels = [subject?.name, concept?.label, material?.name].filter(Boolean);

  // Re-mount the active tab when its URL inputs change (e.g. arriving from another page)
  const tabKey = `${tab}|${params.toString()}`;
  const common = { options, subjectId, conceptId, materialId };

  return (
    <div className="min-w-0">
      <PageHeader icon={Brain} title="Practice"
        subtitle="Active recall beats re-reading. Every answer updates your mastery and gaps." />

      <div className="flex flex-col gap-3 mb-5">
        <Tabs tabs={TABS} value={tab} onChange={changeTab} className="self-start" />
        {filterLabels.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
            <span>Focused on</span>
            {filterLabels.map(l => <Badge key={l} tone="blue">{l}</Badge>)}
            <button type="button" onClick={clearFilters} className="inline-flex items-center gap-1 font-semibold hover:text-slate-800 dark:hover:text-white">
              <X className="w-3.5 h-3.5" aria-hidden /> Clear
            </button>
          </div>
        )}
      </div>

      <div role="tabpanel" aria-label={TABS.find(t => t.value === tab)?.label}>
        {tab === 'flashcards' && <FlashcardsTab key={tabKey} {...common} />}
        {tab === 'quiz' && <QuizTab key={tabKey} {...common} />}
        {tab === 'feynman' && <FeynmanTab key={tabKey} {...common} />}
        {tab === 'mock' && <MockExamTab key={tabKey} {...common} />}
        {tab === 'answers' && <AnswersTab key={tabKey} {...common} params={params} />}
      </div>
    </div>
  );
}
