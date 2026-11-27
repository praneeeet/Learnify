// Shared helpers for material types, ingest status and uploads (used by the materials and reader pages).
import { FileText, Presentation, FileCode, Link as LinkIcon, Youtube, Table, Sigma, File, FileType } from 'lucide-react';

export const MAX_UPLOAD_MB = 50;
export const MAX_UPLOAD_BYTES = MAX_UPLOAD_MB * 1024 * 1024;

// Mirrors server/middleware/upload.js DOC_EXT
const ALLOWED_EXT = ['pdf', 'docx', 'pptx', 'txt', 'md', 'markdown', 'csv', 'tsv', 'tex', 'py', 'js', 'jsx', 'ts', 'tsx',
  'java', 'cpp', 'c', 'cs', 'go', 'rs', 'rb', 'php', 'sql', 'sh', 'json', 'html', 'htm'];
export const ACCEPT = ALLOWED_EXT.map(e => `.${e}`).join(',');

export const fileExt = name => (String(name).match(/\.([a-z0-9]+)$/i)?.[1] || '').toLowerCase();
export const isAllowedFile = name => ALLOWED_EXT.includes(fileExt(name));

export const TYPE_META = {
  PDF: { label: 'PDF', icon: FileText, cls: 'bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300' },
  DOCX: { label: 'Word', icon: FileType, cls: 'bg-blue-100 text-blue-700 dark:bg-blue-950 dark:text-blue-300' },
  SLIDES: { label: 'Slides', icon: Presentation, cls: 'bg-orange-100 text-orange-700 dark:bg-orange-950 dark:text-orange-300' },
  TXT: { label: 'Text', icon: FileText, cls: 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300' },
  MD: { label: 'Markdown', icon: FileText, cls: 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300' },
  CODE: { label: 'Code', icon: FileCode, cls: 'bg-violet-100 text-violet-700 dark:bg-violet-950 dark:text-violet-300' },
  DATA: { label: 'Data', icon: Table, cls: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300' },
  LATEX: { label: 'LaTeX', icon: Sigma, cls: 'bg-teal-100 text-teal-700 dark:bg-teal-950 dark:text-teal-300' },
  LINK: { label: 'Web', icon: LinkIcon, cls: 'bg-sky-100 text-sky-700 dark:bg-sky-950 dark:text-sky-300' },
  VIDEO: { label: 'Video', icon: Youtube, cls: 'bg-red-100 text-red-700 dark:bg-red-950 dark:text-red-300' },
};
export const typeMeta = type => TYPE_META[String(type || '').toUpperCase()] || { label: type || 'File', icon: File, cls: TYPE_META.TXT.cls };

export const KIND_LABEL = { material: 'Material', syllabus: 'Syllabus', past_paper: 'Past paper' };

export const isProcessing = m => m?.ingestStatus === 'pending' || m?.ingestStatus === 'processing';

export const STATUS_META = {
  pending: { label: 'Queued', tone: 'slate' },
  processing: { label: 'Processing', tone: 'blue' },
  ready: { label: 'Ready', tone: 'green' },
  failed: { label: 'Failed', tone: 'red' },
};

export function formatBytes(n) {
  if (!n && n !== 0) return '';
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

/** YouTube video id from any common URL form, or null. */
export function youtubeId(url) {
  if (!url) return null;
  try {
    const u = new URL(url);
    const host = u.hostname.replace(/^www\.|^m\./, '');
    if (host === 'youtu.be') return u.pathname.slice(1).split('/')[0] || null;
    if (host.endsWith('youtube.com') || host.endsWith('youtube-nocookie.com')) {
      if (u.searchParams.get('v')) return u.searchParams.get('v');
      const m = u.pathname.match(/\/(?:embed|shorts|live|v)\/([\w-]{6,})/);
      if (m) return m[1];
    }
  } catch { /* not a URL */ }
  return null;
}

export const isYouTubeUrl = url => Boolean(youtubeId(url));

/** Subject id from a `?subject=` value that may be an id or a subject name. */
export function resolveSubjectParam(value, subjects = []) {
  if (!value) return '';
  if (/^\d+$/.test(value)) return value;
  const hit = subjects.find(s => s.name.toLowerCase() === String(value).toLowerCase());
  return hit ? String(hit.id) : '';
}
