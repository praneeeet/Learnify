// AI tutor chat: grounded in the user's materials, hybrid (materials + expand), or open learning outside materials.
// Honours ?q ?doc ?subject ?concept ?mode ?scope.
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  MessageSquare, Trash2, X, FileText, Network, WifiOff, GraduationCap, HelpCircle,
  BookOpen, Sparkles, Globe,
} from 'lucide-react';
import {
  chat as chatApi, concepts as conceptsApi, materials as materialsApi,
  reader as readerApi, subjects as subjectsApi, tasks as tasksApi,
} from '../services/api';
import { useToast } from '../components/Toast';
import { Button, ConfirmDialog, ErrorState, PageHeader, Select, Skeleton, Tabs } from '../components/ui';
import ChatMessage from '../components/chat/ChatMessage';
import ChatComposer from '../components/chat/ChatComposer';
import ActionNotice from '../components/reader/ActionNotice';

const MODES = [
  { value: 'tutor', label: 'Tutor', icon: GraduationCap },
  { value: 'socratic', label: 'Socratic', icon: HelpCircle },
];
const SCOPES = [
  { value: 'materials', label: 'My Materials', icon: BookOpen },
  { value: 'hybrid', label: 'Materials + Expand', icon: Sparkles },
  { value: 'outside', label: 'Outside Materials', icon: Globe },
];
const MODE_HINT = {
  tutor: 'Clear explanations with examples.',
  socratic: 'Guides you step by step with questions instead of giving the answer.',
};
const SCOPE_HINT = {
  materials: 'Answers strictly from your uploaded materials, with page citations.',
  hybrid: 'Answers from your materials first with citations, then expands beyond them.',
  outside: 'Open learning — ask about any topic, prerequisite, or skill outside your materials.',
};

const truncate = (s, n) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);
let keySeq = 0;
const newKey = p => `${p}${Date.now()}-${++keySeq}`;

function fromHistory(m) {
  return {
    key: `h${m.id}`, id: m.id, role: m.role, content: m.content || '',
    sources: m.sources || [], mode: m.mode, scope: m.scope || 'materials', status: 'done',
  };
}

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  }
}

function ScopeChip({ icon: Icon, label, onRemove, removeLabel }) {
  return (
    <span className="inline-flex items-center gap-1.5 max-w-full pl-3 pr-1 py-1 rounded-full bg-blue-50 dark:bg-blue-950/60 text-[#3555F5] dark:text-blue-300 text-xs font-semibold border border-blue-100 dark:border-blue-900">
      <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden />
      <span className="truncate">{label}</span>
      <button type="button" onClick={onRemove} aria-label={removeLabel} title={removeLabel}
        className="p-0.5 rounded-full hover:bg-blue-100 dark:hover:bg-blue-900 shrink-0">
        <X className="w-3.5 h-3.5" aria-hidden />
      </button>
    </span>
  );
}

export default function ChatPage() {
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const toast = useToast();
  const docId = /^\d+$/.test(params.get('doc') || '') ? Number(params.get('doc')) : null;
  const subjectId = /^\d+$/.test(params.get('subject') || '') ? Number(params.get('subject')) : null;
  const conceptId = /^\d+$/.test(params.get('concept') || '') ? Number(params.get('concept')) : null;
  const mode = params.get('mode') === 'socratic' ? 'socratic' : 'tutor';
  const scope = ['materials', 'hybrid', 'outside'].includes(params.get('scope')) ? params.get('scope') : 'materials';

  const [subjectsList, setSubjectsList] = useState([]);
  const [materialsList, setMaterialsList] = useState([]);
  const [docInfo, setDocInfo] = useState(null);
  const [conceptInfo, setConceptInfo] = useState(null);
  const [history, setHistory] = useState({ loading: true, error: null });
  const [messages, setMessages] = useState([]);
  const [streaming, setStreaming] = useState(false);
  const [aiDown, setAiDown] = useState(false);
  const [input, setInput] = useState('');
  const [confirmClear, setConfirmClear] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [notice, setNotice] = useState(null);
  const [srStatus, setSrStatus] = useState('');
  const abortRef = useRef(null);
  const autoSent = useRef(false);
  const endRef = useRef(null);
  const pinned = useRef(true);
  const composerRef = useRef(null);
  const histSeq = useRef(0);

  const setParam = useCallback((key, value) => {
    setParams(prev => {
      const next = new URLSearchParams(prev);
      if (value == null || value === '') next.delete(key); else next.set(key, String(value));
      return next;
    }, { replace: true });
  }, [setParams]);

  // Load subjects & materials for the inline scope picker
  useEffect(() => {
    subjectsApi.list().then(r => setSubjectsList(r.subjects || [])).catch(() => {});
    materialsApi.list().then(r => setMaterialsList(r.materials || [])).catch(() => {});
  }, []);

  // Scope labels
  useEffect(() => {
    setDocInfo(null);
    if (!docId) return;
    materialsApi.get(docId)
      .then(r => setDocInfo({ name: r.material?.name || `Material #${docId}` }))
      .catch(err => setDocInfo({ name: err.status === 404 ? 'Material not found' : `Material #${docId}`, missing: err.status === 404 }));
  }, [docId]);
  useEffect(() => {
    setConceptInfo(null);
    if (!conceptId) return;
    conceptsApi.get(conceptId)
      .then(r => setConceptInfo({ label: r.concept?.label || `Concept #${conceptId}` }))
      .catch(() => setConceptInfo({ label: `Concept #${conceptId}` }));
  }, [conceptId]);

  // History for this scope
  const loadHistory = useCallback(async () => {
    const id = ++histSeq.current;
    setHistory({ loading: true, error: null });
    try {
      const q = scope === 'outside'
        ? { scope: 'outside', subjectId: subjectId || undefined }
        : { materialId: docId || undefined, subjectId: docId ? undefined : (subjectId || undefined), scope: 'materials' };
      const res = await chatApi.history(q);
      if (id !== histSeq.current) return;
      setMessages((res.messages || []).map(fromHistory));
      setHistory({ loading: false, error: null });
      pinned.current = true;
    } catch (err) {
      if (id === histSeq.current) setHistory({ loading: false, error: err });
    }
  }, [docId, subjectId, scope]);
  useEffect(() => {
    abortRef.current?.abort();
    loadHistory();
  }, [loadHistory]);
  useEffect(() => () => abortRef.current?.abort(), []);

  // Keep the newest message in view while the reader is at the bottom
  useEffect(() => {
    const el = endRef.current;
    if (!el) return undefined;
    const io = new IntersectionObserver(([e]) => { pinned.current = e.isIntersecting; }, { rootMargin: '0px 0px 120px 0px' });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  useEffect(() => {
    if (pinned.current) endRef.current?.scrollIntoView({ block: 'end', behavior: streaming ? 'auto' : 'smooth' });
  }, [messages, streaming]);

  const send = useCallback(async raw => {
    const message = raw.trim();
    if (!message || abortRef.current) return;
    const userKey = newKey('u');
    const asstKey = newKey('a');
    setMessages(ms => [...ms,
      { key: userKey, role: 'user', content: message, mode, scope },
      { key: asstKey, role: 'assistant', content: '', sources: [], mode, scope, status: 'streaming', question: message }]);
    setInput('');
    setStreaming(true);
    setSrStatus('The tutor is answering…');
    pinned.current = true;
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    const update = patch => setMessages(ms => ms.map(m => (m.key === asstKey ? { ...m, ...(typeof patch === 'function' ? patch(m) : patch) } : m)));
    try {
      const payload = {
        message,
        materialId: scope === 'outside' ? undefined : (docId || undefined),
        subjectId: docId && scope !== 'outside' ? undefined : (subjectId || undefined),
        conceptId: conceptId || undefined,
        mode,
        scope,
      };
      await chatApi.stream(payload, {
        signal: ctrl.signal,
        onCitations: c => update({ sources: Array.isArray(c) ? c : [] }),
        onDelta: t => update(m => ({ content: m.content + t })),
        onDone: d => {
          const msg = d?.message;
          update(m => ({
            status: 'done',
            id: (msg && typeof msg === 'object' && msg.id) || m.id,
            content: (msg && typeof msg === 'object' && msg.content) || (typeof msg === 'string' && msg) || m.content,
            sources: (msg && typeof msg === 'object' && msg.sources?.length ? msg.sources : null) || m.sources,
            scope: (msg && typeof msg === 'object' && msg.scope) || m.scope,
          }));
        },
        onError: e => {
          if (e?.code === 'ai_unavailable') setAiDown(true);
          update({ status: 'error', error: e?.message || 'The tutor ran into a problem. Please try again.' });
        },
      });
      update(m => (m.status === 'streaming' ? { status: 'done' } : {}));
      setAiDown(false);
    } catch (err) {
      if (err.name === 'AbortError') {
        update({ status: 'stopped' });
      } else if (err.status === 503 || err.code === 'ai_unavailable') {
        setAiDown(true);
        setMessages(ms => ms.filter(m => m.key !== asstKey).map(m => (m.key === userKey ? { ...m, failed: true } : m)));
      } else if (err.status === 429) {
        update({ status: 'error', error: 'You are sending questions faster than the AI quota allows. Wait a moment and try again.' });
      } else {
        update({ status: 'error', error: err.message });
      }
    } finally {
      if (abortRef.current === ctrl) abortRef.current = null;
      setStreaming(false);
      setSrStatus('Answer finished.');
    }
  }, [docId, subjectId, conceptId, mode, scope]);

  // ?q: send once, then drop it from the URL so a refresh does not resend
  useEffect(() => {
    const q = params.get('q');
    if (!q || autoSent.current || history.loading) return;
    autoSent.current = true;
    setParam('q', null);
    send(q);
  }, [params, history.loading, send, setParam]);

  const stop = () => abortRef.current?.abort();

  const retry = m => {
    setMessages(ms => ms.filter(x => x.key !== m.key));
    send(m.content);
  };

  const questionFor = m => {
    if (m.question) return m.question;
    const idx = messages.findIndex(x => x.key === m.key);
    for (let i = idx - 1; i >= 0; i--) if (messages[i].role === 'user') return messages[i].content;
    return '';
  };

  const onCitation = useCallback(c => {
    if (c?.link) navigate(c.link, { state: { snippet: c.snippet } });
  }, [navigate]);

  const onCopy = async m => {
    const ok = await copyText(m.content);
    if (!ok) toast.error('Could not copy to the clipboard');
    return ok;
  };
  const onPlan = async m => {
    const q = questionFor(m);
    const topic = q ? truncate(q.replace(/\s+/g, ' '), 70) : docInfo?.name || conceptInfo?.label || 'chat answer';
    try {
      await tasksApi.create({
        title: `Review: ${topic}`, minutes: 20, source: 'chat',
        materialId: docInfo?.missing ? undefined : docId || undefined, conceptId: conceptId || undefined,
      });
      setNotice({ id: Date.now(), message: 'Added to today’s plan.', link: { to: '/planner', label: 'Open planner' } });
    } catch (err) {
      toast.error(err);
    }
  };
  const onFlashcard = async m => {
    try {
      const { card } = await readerApi.flashcard({
        text: m.content,
        materialId: scope === 'outside' || docInfo?.missing ? undefined : docId || undefined,
      });
      setNotice({ id: Date.now(), message: card?.front ? `Flashcard created: “${truncate(card.front, 70)}”.` : 'Flashcard created.', link: { to: '/practice?tab=flashcards', label: 'Review cards' } });
    } catch (err) {
      toast.error(err.status === 503 ? 'The AI tutor is not available right now.' : err);
    }
  };

  async function clearHistory() {
    setClearing(true);
    try {
      abortRef.current?.abort();
      const q = scope === 'outside'
        ? { scope: 'outside', subjectId: subjectId || undefined }
        : { materialId: docId || undefined, subjectId: docId ? undefined : (subjectId || undefined), scope: 'materials' };
      await chatApi.clear(q);
      setMessages([]);
      setConfirmClear(false);
      toast.success('Conversation cleared');
      composerRef.current?.focus();
    } catch (err) {
      toast.error(err);
    } finally {
      setClearing(false);
    }
  }
  const closeClear = useCallback(() => setConfirmClear(false), []);
  const dismissNotice = useCallback(() => setNotice(null), []);

  const selectedSubject = subjectId ? subjectsList.find(s => Number(s.id) === subjectId) : null;
  const filteredMaterials = subjectId ? materialsList.filter(m => Number(m.subjectId) === subjectId) : materialsList;

  const suggestions = scope === 'outside' ? [
    'Teach me a foundational topic from scratch with an intuitive analogy',
    'Explain how Bayes’ theorem works with a concrete example',
    'Help me understand recursion vs dynamic programming',
  ] : docId ? [
    'Summarise the key points of this material',
    'Which concepts in this material matter most for the exam?',
    'Ask me three questions to check I understood it',
  ] : conceptId ? [
    `Explain ${conceptInfo?.label || 'this concept'} simply, with an example`,
    `What do I need to know before ${conceptInfo?.label || 'this concept'}?`,
    'Give me a practice question on it',
  ] : [
    'Explain the hardest idea in my materials simply',
    'What are the key definitions I should know?',
    'Ask me a question to test my understanding',
  ];

  const scopeName = scope === 'outside'
    ? 'any topic (outside your materials)'
    : docId ? `“${docInfo?.name || 'this material'}”`
      : selectedSubject ? `${selectedSubject.name} materials`
        : conceptId ? (conceptInfo?.label || 'this concept')
          : 'your materials and notes';

  const setScopeValue = nextScope => {
    setParams(prev => {
      const n = new URLSearchParams(prev);
      if (nextScope === 'materials') n.delete('scope'); else n.set('scope', nextScope);
      if (nextScope === 'outside') n.delete('doc');
      return n;
    }, { replace: true });
  };

  return (
    <div className="max-w-3xl mx-auto flex flex-col min-h-[75vh] animate-fade-in">
      <PageHeader icon={MessageSquare} title="AI Tutor"
        subtitle={scope === 'outside' ? 'Open learning — explore prerequisites or any topic beyond your uploaded files.' : `Answers come from ${scopeName}${scope === 'hybrid' ? ' + broader explanations' : ', with sources you can open'}.`}
        actions={messages.length > 0 && (
          <Button variant="ghost" size="sm" icon={Trash2} onClick={() => setConfirmClear(true)} disabled={streaming}>Clear history</Button>
        )} />

      <div className="space-y-3 mb-4">
        <div className="flex flex-col gap-2">
          <div className="flex flex-col sm:flex-row sm:items-center gap-2">
            <Tabs tabs={SCOPES} value={scope} onChange={setScopeValue} />
            <p className="text-xs text-slate-500 dark:text-slate-400">{SCOPE_HINT[scope]}</p>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center gap-2">
            <Tabs tabs={MODES} value={mode} onChange={v => setParam('mode', v === 'tutor' ? null : v)} />
            {scope !== 'outside' && (subjectsList.length > 0 || materialsList.length > 0) && (
              <div className="flex flex-wrap gap-2 sm:ml-auto">
                {subjectsList.length > 0 && (
                  <Select aria-label="Filter tutor by subject" value={subjectId ? String(subjectId) : ''}
                    onChange={e => {
                      const val = e.target.value;
                      setParams(prev => {
                        const n = new URLSearchParams(prev);
                        if (val) n.set('subject', val); else n.delete('subject');
                        n.delete('doc');
                        return n;
                      }, { replace: true });
                    }}
                    className="!w-auto text-xs py-1.5 min-w-[9rem]">
                    <option value="">All subjects</option>
                    {subjectsList.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
                  </Select>
                )}
                {filteredMaterials.length > 0 && (
                  <Select aria-label="Focus tutor on a specific material" value={docId ? String(docId) : ''}
                    onChange={e => setParam('doc', e.target.value || null)}
                    className="!w-auto text-xs py-1.5 max-w-[14rem]">
                    <option value="">All materials</option>
                    {filteredMaterials.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
                  </Select>
                )}
              </div>
            )}
          </div>
        </div>

        {(docId || conceptId || (scope !== 'outside' && selectedSubject)) && (
          <div className="flex flex-wrap gap-2" aria-label="Chat scope">
            {scope !== 'outside' && selectedSubject && !docId && (
              <ScopeChip icon={BookOpen} label={`Subject: ${selectedSubject.name}`} removeLabel="Clear subject filter"
                onRemove={() => setParam('subject', null)} />
            )}
            {scope !== 'outside' && docId && (
              <ScopeChip icon={FileText} label={`Chatting about: ${docInfo?.name || '…'}`} removeLabel="Stop chatting about this material"
                onRemove={() => setParam('doc', null)} />
            )}
            {conceptId && (
              <ScopeChip icon={Network} label={`Concept: ${conceptInfo?.label || '…'}`} removeLabel="Remove concept focus"
                onRemove={() => setParam('concept', null)} />
            )}
          </div>
        )}
        {aiDown && (
          <div role="alert" className="rounded-2xl border border-amber-200 dark:border-amber-900 bg-amber-50 dark:bg-amber-950/40 p-3 flex items-start gap-2.5">
            <WifiOff className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" aria-hidden />
            <div className="flex-1 text-sm text-amber-900 dark:text-amber-100">
              <p className="font-semibold">The AI tutor is unavailable right now.</p>
              <p className="text-xs mt-0.5 text-amber-800/80 dark:text-amber-200/80">No AI key is configured on the server (or the AI service is down). Your materials, notes and practice still work.</p>
            </div>
            <button type="button" onClick={() => setAiDown(false)} aria-label="Dismiss" className="opacity-60 hover:opacity-100"><X className="w-4 h-4" aria-hidden /></button>
          </div>
        )}
      </div>

      <span className="sr-only" aria-live="polite">{srStatus}</span>
      <div className="flex-1 space-y-5 pb-4">
        {history.loading ? (
          <div className="space-y-4">
            <Skeleton className="h-10 w-2/3 ml-auto" /><Skeleton className="h-24 w-5/6" />
          </div>
        ) : history.error ? (
          <ErrorState error={history.error} onRetry={loadHistory} />
        ) : messages.length === 0 ? (
          <div className="py-8 text-center space-y-4">
            <div className="w-12 h-12 rounded-2xl bg-blue-50 dark:bg-blue-950 text-[#3555F5] flex items-center justify-center mx-auto">
              <MessageSquare className="w-6 h-6" aria-hidden />
            </div>
            <div>
              <p className="font-semibold text-slate-800 dark:text-slate-100">Ask anything about {scopeName}</p>
              <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
                {scope === 'outside'
                  ? 'Learn new concepts, refresh prerequisites, or explore topics outside your uploaded materials.'
                  : scope === 'hybrid'
                    ? 'Grounded in your materials first, with extra explanations and examples beyond them.'
                    : 'The tutor answers from your own materials with citations and tells you when something isn’t covered.'}
              </p>
            </div>
            <div className="flex flex-col sm:flex-row sm:flex-wrap justify-center gap-2">
              {suggestions.map(s => (
                <button key={s} type="button" onClick={() => send(s)} disabled={streaming}
                  className="px-3.5 py-2 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:border-[#3555F5] hover:text-[#3555F5] text-left sm:text-center">
                  {s}
                </button>
              ))}
            </div>
          </div>
        ) : (
          messages.map(m => (
            <ChatMessage key={m.key} m={m} onCitation={onCitation} onCopy={onCopy} onPlan={onPlan} onFlashcard={onFlashcard} onRetry={retry} />
          ))
        )}
        <div ref={endRef} aria-hidden />
      </div>

      <div className="sticky bottom-0 z-10 pt-2 pb-3 bg-gradient-to-t from-[#F4F6FB] via-[#F4F6FB]/95 to-transparent dark:from-slate-950 dark:via-slate-950/95">
        <ChatComposer ref={composerRef} value={input} onChange={setInput} onSend={send} onStop={stop} streaming={streaming}
          placeholder={mode === 'socratic' ? 'What are you trying to understand?' : scope === 'outside' ? 'Ask about any topic (outside your materials)…' : 'Ask about your materials…'} />
        <p className="text-[10px] text-slate-400 text-center mt-1.5 hidden sm:block">Enter to send · Shift+Enter for a new line</p>
      </div>

      <ConfirmDialog open={confirmClear} title="Clear conversation?" confirmLabel="Clear" loading={clearing} onConfirm={clearHistory} onCancel={closeClear}
        message={docId ? 'All messages about this material will be deleted. This cannot be undone.' : 'All messages in this general conversation will be deleted. This cannot be undone.'} />
      <ActionNotice notice={notice} onDismiss={dismissNotice} />
    </div>
  );
}
