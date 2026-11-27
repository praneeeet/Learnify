import React, { useCallback, useState } from 'react';
import { Link } from 'react-router-dom';
import { Play, CalendarDays } from 'lucide-react';
import { dashboard as dashboardApi, planner as plannerApi } from '../services/api';
import { useAsync } from '../hooks/useAsync';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../components/Toast';
import { ErrorState, Skeleton } from '../components/ui';
import NextExamCard from '../components/dashboard/NextExamCard';
import TodayCard from '../components/dashboard/TodayCard';
import { StatsRow, PrioritiesCard, SubjectsCard, RecentMaterialsCard, GettingStarted } from '../components/dashboard/DashboardCards';
import ExamModal from '../components/planner/ExamModal';
import { useStartFocus } from '../components/planner/useStartFocus';
import { fmtMinutes, sortTasks } from '../components/planner/plannerUtils';

function greeting(date = new Date()) {
  const h = date.getHours();
  if (h < 5) return 'Up late';
  if (h < 12) return 'Good morning';
  if (h < 18) return 'Good afternoon';
  return 'Good evening';
}

export default function DashboardPage() {
  const { user: authUser } = useAuth();
  const toast = useToast();
  const startFocus = useStartFocus();
  const { data, error, loading, reload, setData } = useAsync(() => dashboardApi(), []);
  const [examModal, setExamModal] = useState(false);
  const [generating, setGenerating] = useState(false);
  const closeExamModal = useCallback(() => setExamModal(false), []);
  const openExamModal = useCallback(() => setExamModal(true), []);

  if (!data) {
    if (error) return <div className="py-6"><ErrorState error={error} onRetry={reload} /></div>;
    return <DashboardSkeleton />;
  }

  const user = data.user || authUser || {};
  const firstName = (user.name || '').trim().split(/\s+/)[0];
  const today = data.today || [];
  const open = sortTasks(today.filter(t => t.status !== 'done'));
  const openMinutes = open.reduce((s, t) => s + (Number(t.minutes) || 0), 0);
  const exam = data.nextExam;
  const subjects = data.subjects || [];

  const setToday = updater => setData(d => ({ ...d, today: typeof updater === 'function' ? updater(d.today || []) : updater }));

  const generate = async () => {
    setGenerating(true);
    try {
      const res = await plannerApi.generate({ examId: exam?.id });
      toast.success(`Plan generated: ${res.created ?? 0} tasks created.`);
      reload();
    } catch (err) {
      toast.error(err);
    } finally {
      setGenerating(false);
    }
  };

  const summary = today.length === 0
    ? 'Nothing planned for today yet.'
    : open.length === 0
      ? `All ${today.length} of today's tasks are done. Great work.`
      : `${open.length} task${open.length === 1 ? '' : 's'} left today · ${fmtMinutes(openMinutes)} of study.`;

  return (
    <div className="space-y-6 pb-12">
      {/* Hero */}
      <section className="relative overflow-hidden rounded-3xl bg-[#3252EA] p-6 sm:p-8 text-white shadow-md">
        <div aria-hidden className="absolute -right-16 -top-16 w-72 h-72 rounded-full bg-blue-500/30 blur-2xl pointer-events-none" />
        <div aria-hidden className="absolute right-16 -bottom-14 w-56 h-56 rounded-full bg-indigo-700/40 pointer-events-none" />
        <div className="relative z-10 max-w-xl">
          <p className="text-white/80 text-sm font-medium">{greeting()}{firstName ? `, ${firstName}` : ''}</p>
          <h1 className="text-2xl sm:text-3xl font-extrabold mt-1 tracking-tight leading-tight">
            {exam && exam.daysLeft != null && exam.daysLeft >= 0
              ? `${exam.daysLeft === 0 ? 'Exam day' : `${exam.daysLeft} day${exam.daysLeft === 1 ? '' : 's'}`}${exam.daysLeft === 0 ? ': ' : ' until '}${exam.name}`
              : 'Ready to study?'}
          </h1>
          <p className="text-white/85 text-sm mt-2">{summary}</p>
          <div className="flex flex-wrap gap-2 mt-5">
            {open[0] && (
              <button type="button" onClick={() => startFocus(open[0])}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-white text-[#3252EA] font-semibold text-sm shadow-sm hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70 max-w-full">
                <Play className="w-4 h-4 shrink-0" aria-hidden /><span className="truncate">Start: {open[0].title}</span>
              </button>
            )}
            <Link to="/planner"
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-white/15 hover:bg-white/25 text-white font-semibold text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70">
              <CalendarDays className="w-4 h-4" aria-hidden />Open planner
            </Link>
          </div>
        </div>
      </section>

      {error && <ErrorState error={error} onRetry={reload} />}

      <StatsRow stats={{ ...data.stats, tasksToday: today.length, tasksDoneToday: today.length - open.length }} />

      <GettingStarted hasExam={Boolean(exam)} hasMaterial={(data.recentMaterials || []).length > 0} hasPlan={today.length > 0}
        onAddExam={openExamModal} onGenerate={generate} generating={generating} />

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-7 space-y-6">
          <TodayCard tasks={today} setTasks={setToday} subjects={subjects} exam={exam} startFocus={startFocus} onPlanGenerated={reload} />
          <SubjectsCard subjects={subjects} onSubjectCreated={s => setData(d => ({ ...d, subjects: [...(d.subjects || []), s] }))} />
        </div>
        <div className="lg:col-span-5 space-y-6">
          <NextExamCard exam={exam} forecast={data.forecast} onAddExam={openExamModal} />
          <PrioritiesCard priorities={data.priorities || []} />
          <RecentMaterialsCard materials={data.recentMaterials || []} />
        </div>
      </div>

      {loading && <p className="sr-only" role="status">Refreshing dashboard</p>}

      <ExamModal open={examModal} subjects={subjects} onClose={closeExamModal} onCreated={() => reload()} />
    </div>
  );
}

function DashboardSkeleton() {
  return (
    <div className="space-y-6 pb-12" role="status" aria-label="Loading dashboard">
      <Skeleton className="h-44 rounded-3xl" />
      <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-6 gap-3">
        {Array.from({ length: 6 }, (_, i) => <Skeleton key={i} className="h-20 rounded-3xl" />)}
      </div>
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 space-y-6"><Skeleton className="h-80 rounded-3xl" /><Skeleton className="h-48 rounded-3xl" /></div>
        <div className="lg:col-span-5 space-y-6"><Skeleton className="h-72 rounded-3xl" /><Skeleton className="h-40 rounded-3xl" /></div>
      </div>
    </div>
  );
}
