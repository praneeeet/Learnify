// Materials library: upload (drag & drop), add links, filter, and manage course materials.
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { FolderOpen, Link as LinkIcon, Search, LayoutGrid, List as ListIcon, X, NotebookPen, Target, Network } from 'lucide-react';
import { materials as materialsApi, subjects as subjectsApi } from '../services/api';
import { useToast } from '../components/Toast';
import { Button, Card, Badge, ConfirmDialog, EmptyState, ErrorState, Field, Input, PageHeader, Select, Skeleton, cx } from '../components/ui';
import UploadZone from '../components/materials/UploadZone';
import AddLinkModal from '../components/materials/AddLinkModal';
import MaterialCard from '../components/materials/MaterialCard';
import EditMaterialModal from '../components/materials/EditMaterialModal';
import { isProcessing, resolveSubjectParam } from '../components/materials/materialMeta';

const POLL_MS = 3000;
const VIEW_KEY = 'studyos_materials_view';

function readView() {
  try { return localStorage.getItem(VIEW_KEY) === 'list' ? 'list' : 'grid'; } catch { return 'grid'; }
}

export default function MaterialsPage() {
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const [subjects, setSubjects] = useState([]);
  const [subjectsLoaded, setSubjectsLoaded] = useState(false);
  const [list, setList] = useState(null);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState(params.get('q') || '');
  const [kind, setKind] = useState('');
  const [view, setView] = useState(readView);
  const [linkOpen, setLinkOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [deleting, setDeleting] = useState(null);
  const [deletePending, setDeletePending] = useState(false);
  const [retrying, setRetrying] = useState(() => new Set());
  const seq = useRef(0);

  const subjectId = resolveSubjectParam(params.get('subject'), subjects);
  const q = params.get('q') || '';

  // Subjects (for filters, badges and pickers)
  useEffect(() => {
    const fetchSubjects = () => {
      subjectsApi.list()
        .then(r => setSubjects(r.subjects || []))
        .catch(err => toast.error(`Could not load subjects: ${err.message}`))
        .finally(() => setSubjectsLoaded(true));
    };
    fetchSubjects();
    window.addEventListener('studyos:subjects-changed', fetchSubjects);
    return () => window.removeEventListener('studyos:subjects-changed', fetchSubjects);
  }, [toast]);

  // Keep the search box and ?q in sync (debounced)
  const pushedQ = useRef(params.get('q') || '');
  useEffect(() => {
    // Only follow ?q when it changed from outside (e.g. the global search), not from our own debounce
    const urlQ = params.get('q') || '';
    if (urlQ !== pushedQ.current) { pushedQ.current = urlQ; setSearch(urlQ); }
  }, [params]);
  useEffect(() => {
    const t = setTimeout(() => {
      const value = search.trim();
      if ((params.get('q') || '') === value) return;
      pushedQ.current = value;
      const next = new URLSearchParams(params);
      if (value) next.set('q', value); else next.delete('q');
      setParams(next, { replace: true });
    }, 300);
    return () => clearTimeout(t);
  }, [search]); // eslint-disable-line react-hooks/exhaustive-deps

  const load = useCallback(async ({ silent = false } = {}) => {
    const id = ++seq.current;
    if (!silent) { setLoading(true); setError(null); }
    try {
      const res = await materialsApi.list({ subjectId: subjectId || undefined, kind: kind || undefined, q: q || undefined });
      if (id === seq.current) { setList(res.materials || []); setError(null); }
    } catch (err) {
      if (id === seq.current && !silent) setError(err);
    } finally {
      if (id === seq.current && !silent) setLoading(false);
    }
  }, [subjectId, kind, q]);

  // Wait for subjects before resolving a ?subject=<name> param
  const needsSubjects = Boolean(params.get('subject')) && !/^\d+$/.test(params.get('subject')) && !subjectsLoaded;
  useEffect(() => { if (!needsSubjects) load(); }, [load, needsSubjects]);

  // Poll while anything is being ingested
  const anyProcessing = (list || []).some(isProcessing);
  useEffect(() => {
    if (!anyProcessing) return undefined;
    const t = setInterval(() => { if (document.visibilityState === 'visible') load({ silent: true }); }, POLL_MS);
    return () => clearInterval(t);
  }, [anyProcessing, load]);

  const subjectColor = useMemo(() => new Map(subjects.map(s => [s.id, s.color])), [subjects]);

  const setSubjectFilter = value => {
    const next = new URLSearchParams(params);
    if (value) next.set('subject', value); else next.delete('subject');
    setParams(next, { replace: true });
  };
  const clearFilters = () => { setKind(''); setSearch(''); setParams({}, { replace: true }); };
  const changeView = v => { setView(v); try { localStorage.setItem(VIEW_KEY, v); } catch { /* ignore */ } };

  const matchesFilters = m => (!subjectId || String(m.subjectId) === String(subjectId)) && (!kind || m.kind === kind);
  const onAdded = useCallback(material => {
    if (!material) return;
    setList(l => (l ? [material, ...l.filter(x => x.id !== material.id)] : [material]));
  }, []);
  const replace = updated => setList(l => (l || []).map(x => (x.id === updated.id ? { ...x, ...updated } : x)));

  async function retry(m) {
    setRetrying(s => new Set(s).add(m.id));
    try {
      const { material } = await materialsApi.reingest(m.id);
      replace(material || { ...m, ingestStatus: 'pending', ingestProgress: 0, ingestError: null });
      toast.info(`Processing “${m.name}” again`);
    } catch (err) {
      toast.error(err);
    } finally {
      setRetrying(s => { const n = new Set(s); n.delete(m.id); return n; });
    }
  }

  async function confirmDelete() {
    if (!deleting) return;
    setDeletePending(true);
    try {
      await materialsApi.remove(deleting.id);
      setList(l => (l || []).filter(x => x.id !== deleting.id));
      toast.success(`Deleted “${deleting.name}”`);
      setDeleting(null);
    } catch (err) {
      toast.error(err);
    } finally {
      setDeletePending(false);
    }
  }

  const closeLink = useCallback(() => setLinkOpen(false), []);
  const closeEdit = useCallback(() => setEditing(null), []);
  const closeDelete = useCallback(() => setDeleting(null), []);

  const visible = (list || []).filter(matchesFilters);
  const filtered = Boolean(subjectId || kind || q);
  const activeSubject = subjects.find(s => String(s.id) === String(subjectId));

  return (
    <div className="space-y-6 animate-fade-in">
      {activeSubject ? (
        <Card className="p-5 border-l-4 shadow-sm" style={{ borderLeftColor: activeSubject.color || '#3555F5' }}>
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div>
              <div className="flex items-center gap-2.5">
                <span className="w-3.5 h-3.5 rounded-full shrink-0" style={{ backgroundColor: activeSubject.color || '#3555F5' }} aria-hidden />
                <h1 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-white tracking-tight">{activeSubject.name}</h1>
                {activeSubject.category && (
                  <Badge variant="neutral" className="text-xs">{activeSubject.category}</Badge>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-3 mt-2 text-xs text-slate-500 dark:text-slate-400">
                <span>{activeSubject.conceptCount ?? 0} concepts</span>
                <span>•</span>
                <span>{activeSubject.materialCount ?? 0} materials</span>
                <span>•</span>
                <span className="font-semibold text-slate-700 dark:text-slate-300">{Math.round(activeSubject.progress || 0)}% mastery</span>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Link
                to={`/notes?subject=${activeSubject.id}`}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors shadow-sm"
              >
                <NotebookPen className="w-3.5 h-3.5 text-[#3555F5]" aria-hidden />
                View Notes
              </Link>
              <Link
                to={`/practice?tab=quiz&subject=${activeSubject.id}`}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors shadow-sm"
              >
                <Target className="w-3.5 h-3.5 text-emerald-600" aria-hidden />
                Practice Quiz
              </Link>
              <Link
                to={`/graph?subject=${activeSubject.id}`}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors shadow-sm"
              >
                <Network className="w-3.5 h-3.5 text-violet-600" aria-hidden />
                Knowledge Graph
              </Link>
              <Button variant="secondary" size="sm" icon={LinkIcon} onClick={() => setLinkOpen(true)}>
                Add link
              </Button>
            </div>
          </div>
        </Card>
      ) : (
        <PageHeader icon={FolderOpen} title="Materials"
          subtitle="Lecture slides, readings, web articles and videos — Learnify reads them and builds your concept map, flashcards and quizzes."
          actions={<Button variant="secondary" icon={LinkIcon} onClick={() => setLinkOpen(true)}>Add link or video</Button>} />
      )}

      <UploadZone subjects={subjects} defaultSubjectId={subjectId} onUploaded={onAdded} />

      <section aria-labelledby="materials-heading" className="space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-end gap-3">
          <h2 id="materials-heading" className="text-lg font-bold text-slate-900 dark:text-white lg:mr-auto">
            Your library {list && <span className="text-slate-400 font-semibold text-sm">({visible.length})</span>}
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-[1fr_auto_auto_auto] gap-2 items-end">
            <Field label="Search materials" className="min-w-0">
              {id => (
                <div className="relative">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" aria-hidden />
                  <Input id={id} type="search" value={search} onChange={e => setSearch(e.target.value)} placeholder="Name or content…" className="pl-9" />
                </div>
              )}
            </Field>
            <Field label="Subject">
              <Select value={subjectId} onChange={e => setSubjectFilter(e.target.value)}>
                <option value="">All subjects</option>
                {subjects.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
              </Select>
            </Field>
            <Field label="Kind">
              <Select value={kind} onChange={e => setKind(e.target.value)}>
                <option value="">All kinds</option>
                <option value="material">Study material</option>
                <option value="syllabus">Syllabus</option>
                <option value="past_paper">Past paper</option>
              </Select>
            </Field>
            <div className="flex gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800 self-end" role="group" aria-label="Layout">
              {[['grid', LayoutGrid, 'Grid view'], ['list', ListIcon, 'List view']].map(([v, Icon, label]) => (
                <button key={v} type="button" aria-label={label} title={label} aria-pressed={view === v} onClick={() => changeView(v)}
                  className={cx('p-1.5 rounded-lg transition-colors', view === v ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm' : 'text-slate-500 hover:text-slate-800 dark:hover:text-white')}>
                  <Icon className="w-4 h-4" aria-hidden />
                </button>
              ))}
            </div>
          </div>
        </div>

        {filtered && (
          <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
            <span>Filtered{q ? ` by “${q}”` : ''}</span>
            <button type="button" onClick={clearFilters} className="inline-flex items-center gap-1 font-semibold text-[#3555F5] hover:underline">
              <X className="w-3 h-3" aria-hidden /> Clear filters
            </button>
          </div>
        )}

        {error ? (
          <ErrorState error={error} onRetry={() => load()} />
        ) : loading && !list ? (
          <div className={cx('grid gap-4', view === 'grid' ? 'grid-cols-1 md:grid-cols-2 xl:grid-cols-3' : 'grid-cols-1')}>
            {[0, 1, 2].map(i => <Skeleton key={i} className={view === 'grid' ? 'h-52 rounded-3xl' : 'h-24 rounded-3xl'} />)}
          </div>
        ) : visible.length === 0 ? (
          filtered ? (
            <EmptyState icon={Search} title="No materials match" description="Try another search or clear the filters."
              action={<Button variant="secondary" size="sm" onClick={clearFilters}>Clear filters</Button>} />
          ) : (
            <EmptyState icon={FolderOpen} title="Your library is empty"
              description="Upload lecture slides, a PDF or your own notes above, or add a web article or YouTube video. Learnify will summarise it and pull out the key concepts." />
          )
        ) : (
          <ul className={cx('grid gap-4', view === 'grid' ? 'grid-cols-1 md:grid-cols-2 xl:grid-cols-3' : 'grid-cols-1', loading && 'opacity-60 transition-opacity')}
            aria-busy={loading}>
            {visible.map(m => (
              <MaterialCard key={m.id} m={m} view={view} subjectColor={subjectColor.get(m.subjectId)}
                onEdit={setEditing} onDelete={setDeleting} onRetry={retry} retrying={retrying.has(m.id)} />
            ))}
          </ul>
        )}
      </section>

      <AddLinkModal open={linkOpen} onClose={closeLink} subjects={subjects} defaultSubjectId={subjectId} onAdded={onAdded} />
      <EditMaterialModal material={editing} subjects={subjects} onClose={closeEdit}
        onSaved={updated => (matchesFilters(updated) ? replace(updated) : setList(l => (l || []).filter(x => x.id !== updated.id)))} />
      <ConfirmDialog open={Boolean(deleting)} title="Delete material?" loading={deletePending}
        message={deleting ? `“${deleting.name}” will be deleted together with its file, passages, highlights and reading history. This cannot be undone.` : ''}
        onConfirm={confirmDelete} onCancel={closeDelete} />
    </div>
  );
}
