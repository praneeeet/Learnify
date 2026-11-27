// One material in the grid or list view: type, subject, summary, counts, ingest status and actions.
import React from 'react';
import { Link } from 'react-router-dom';
import { BookOpen, MessageSquare, Target, MoreVertical, Pencil, Trash2, RefreshCw, ExternalLink, AlertTriangle, FileStack } from 'lucide-react';
import { Badge, Card, ProgressBar, cx, timeAgo } from '../ui';
import Menu from './Menu';
import { KIND_LABEL, STATUS_META, isProcessing, typeMeta } from './materialMeta';

const linkBtn = 'inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3555F5]/50';

function TypeIcon({ type, className }) {
  const meta = typeMeta(type);
  const Icon = meta.icon;
  return (
    <div className={cx('w-10 h-10 rounded-xl flex items-center justify-center shrink-0', meta.cls, className)} title={meta.label}>
      <Icon className="w-5 h-5" aria-hidden />
      <span className="sr-only">{meta.label}</span>
    </div>
  );
}

function IngestStatus({ m, onRetry, retrying }) {
  if (isProcessing(m)) {
    return (
      <div className="space-y-1">
        <div className="flex items-center justify-between text-[11px] font-semibold text-slate-500 dark:text-slate-400">
          <span>{m.ingestStatus === 'pending' ? 'Waiting to be read…' : 'Reading & extracting concepts…'}</span>
          <span>{m.ingestProgress || 0}%</span>
        </div>
        <ProgressBar value={m.ingestProgress || 0} label={`Processing ${m.name}`} />
      </div>
    );
  }
  if (m.ingestStatus === 'failed') {
    return (
      <div role="alert" className="flex items-start gap-2 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 p-2.5">
        <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" aria-hidden />
        <p className="text-xs text-rose-800 dark:text-rose-200 flex-1 break-words">{m.ingestError || 'Processing failed.'}</p>
        <button type="button" onClick={onRetry} disabled={retrying}
          className="text-xs font-bold text-rose-700 dark:text-rose-300 hover:underline shrink-0 inline-flex items-center gap-1 disabled:opacity-50">
          <RefreshCw className={cx('w-3.5 h-3.5', retrying && 'animate-spin')} aria-hidden /> Retry
        </button>
      </div>
    );
  }
  return null;
}

export default function MaterialCard({ m, view = 'grid', subjectColor, onEdit, onDelete, onRetry, retrying }) {
  const status = STATUS_META[m.ingestStatus] || STATUS_META.pending;
  const ready = m.ingestStatus === 'ready';
  const counts = [
    m.pageCount ? `${m.pageCount} page${m.pageCount === 1 ? '' : 's'}` : null,
    ready ? `${m.conceptCount || 0} concept${m.conceptCount === 1 ? '' : 's'}` : null,
    timeAgo(m.createdAt),
  ].filter(Boolean).join(' · ');

  const menu = (
    <Menu label={`More actions for ${m.name}`} icon={MoreVertical} items={[
      { label: 'Rename / move', icon: Pencil, onClick: () => onEdit(m) },
      m.sourceUrl && { label: 'Open original', icon: ExternalLink, onClick: () => window.open(m.sourceUrl, '_blank', 'noopener,noreferrer') },
      (ready || m.ingestStatus === 'failed') && { label: 'Process again', icon: RefreshCw, onClick: () => onRetry(m) },
      { label: 'Delete', icon: Trash2, danger: true, onClick: () => onDelete(m) },
    ]} />
  );

  const actions = (
    <div className="flex items-center gap-1.5 flex-wrap">
      <Link to={`/materials/${m.id}`} className={cx(linkBtn, 'bg-[#3555F5] hover:bg-[#2542D0] text-white')}>
        <BookOpen className="w-3.5 h-3.5" aria-hidden /> Open
      </Link>
      {m.kind === 'past_paper' ? (
        <Link to="/past-papers" className={cx(linkBtn, 'bg-slate-100 hover:bg-slate-200 text-slate-700 dark:bg-slate-800 dark:hover:bg-slate-700 dark:text-slate-200')}>
          <FileStack className="w-3.5 h-3.5" aria-hidden /> Past papers
        </Link>
      ) : (<>
        <Link to={`/chat?doc=${m.id}`} className={cx(linkBtn, 'bg-slate-100 hover:bg-slate-200 text-slate-700 dark:bg-slate-800 dark:hover:bg-slate-700 dark:text-slate-200')}>
          <MessageSquare className="w-3.5 h-3.5" aria-hidden /> Chat<span className="sr-only"> about {m.name}</span>
        </Link>
        <Link to={`/practice?tab=quiz&material=${m.id}`} className={cx(linkBtn, 'bg-slate-100 hover:bg-slate-200 text-slate-700 dark:bg-slate-800 dark:hover:bg-slate-700 dark:text-slate-200')}>
          <Target className="w-3.5 h-3.5" aria-hidden /> Quiz me<span className="sr-only"> on {m.name}</span>
        </Link>
      </>)}
    </div>
  );

  const badges = (
    <div className="flex items-center gap-1.5 flex-wrap">
      {m.subjectName && (
        <Badge className="max-w-[10rem]">
          <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: subjectColor || '#94A3B8' }} aria-hidden />
          <span className="truncate">{m.subjectName}</span>
        </Badge>
      )}
      {m.kind && m.kind !== 'material' && <Badge tone="violet">{KIND_LABEL[m.kind] || m.kind}</Badge>}
      {!ready && <Badge tone={status.tone}>{status.label}</Badge>}
    </div>
  );

  if (view === 'list') {
    return (
      <Card as="li" className="p-4 flex flex-col sm:flex-row sm:items-center gap-3">
        <div className="flex items-start gap-3 min-w-0 flex-1">
          <TypeIcon type={m.type} />
          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex items-start gap-2">
              <Link to={`/materials/${m.id}`} className="font-bold text-slate-900 dark:text-white text-sm leading-snug break-words hover:text-[#3555F5]">{m.name}</Link>
            </div>
            <div className="flex items-center gap-2 flex-wrap text-[11px] text-slate-400">{badges}<span>{counts}</span></div>
            {m.summary && ready && <p className="text-xs text-slate-500 dark:text-slate-400 line-clamp-1">{m.summary}</p>}
            <IngestStatus m={m} onRetry={() => onRetry(m)} retrying={retrying} />
          </div>
        </div>
        <div className="flex items-center gap-1.5 sm:shrink-0 justify-between">
          {actions}
          {menu}
        </div>
      </Card>
    );
  }

  return (
    <Card as="li" className="p-5 flex flex-col gap-3">
      <div className="flex items-start gap-3">
        <TypeIcon type={m.type} />
        <div className="min-w-0 flex-1">
          <Link to={`/materials/${m.id}`} className="font-bold text-slate-900 dark:text-white text-sm leading-snug break-words hover:text-[#3555F5] line-clamp-2">{m.name}</Link>
          <p className="text-[11px] text-slate-400 mt-0.5">{counts}</p>
        </div>
        {menu}
      </div>
      {badges}
      {m.summary && ready && (
        <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed bg-slate-50 dark:bg-slate-800/60 p-3 rounded-xl line-clamp-4">{m.summary}</p>
      )}
      <IngestStatus m={m} onRetry={() => onRetry(m)} retrying={retrying} />
      <div className="mt-auto pt-1">{actions}</div>
    </Card>
  );
}
