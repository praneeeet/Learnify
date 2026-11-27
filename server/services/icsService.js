// Minimal RFC 5545 writer: CRLF line endings, TEXT escaping and folding at 75 octets.
import { addDays } from './taskDto.js';

const CRLF = '\r\n';

/** Escape a TEXT value: backslash, semicolon, comma and newlines. */
export function escapeText(value) {
  return String(value ?? '')
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r\n|\r|\n/g, '\\n');
}

/** Fold a content line so no physical line exceeds 75 octets (continuations start with one space). Never splits a UTF-8 character. */
export function foldLine(line) {
  const LIMIT = 75;
  const out = [];
  let current = '';
  let octets = 0;
  for (const ch of line) {
    const size = Buffer.byteLength(ch, 'utf8');
    if (octets + size > LIMIT) {
      out.push(current);
      current = ' ';
      octets = 1;
    }
    current += ch;
    octets += size;
  }
  out.push(current);
  return out.join(CRLF);
}

const compactDate = iso => iso.replace(/-/g, '');
const pad = n => String(n).padStart(2, '0');
/** UTC timestamp in basic format, e.g. 20261122T101500Z */
export const utcStamp = (d = new Date()) =>
  `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}T${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}Z`;

/**
 * events: { uid, summary, description?, date: 'YYYY-MM-DD' (all-day) | start/end: Date (timed), categories?: string[], status? }
 */
export function buildCalendar(events, { name = 'StudyOS plan', now = new Date() } = {}) {
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//StudyOS//Planner//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${escapeText(name)}`,
  ];
  const stamp = utcStamp(now);
  for (const e of events) {
    lines.push('BEGIN:VEVENT', `UID:${e.uid}`, `DTSTAMP:${stamp}`);
    if (e.date) {
      lines.push(`DTSTART;VALUE=DATE:${compactDate(e.date)}`, `DTEND;VALUE=DATE:${compactDate(addDays(e.date, 1))}`);
      lines.push('TRANSP:TRANSPARENT');
    } else {
      lines.push(`DTSTART:${utcStamp(e.start)}`, `DTEND:${utcStamp(e.end)}`);
    }
    lines.push(`SUMMARY:${escapeText(e.summary)}`);
    if (e.description) lines.push(`DESCRIPTION:${escapeText(e.description)}`);
    if (e.categories?.length) lines.push(`CATEGORIES:${e.categories.map(escapeText).join(',')}`);
    if (e.status) lines.push(`STATUS:${e.status}`);
    lines.push('END:VEVENT');
  }
  lines.push('END:VCALENDAR');
  return lines.map(foldLine).join(CRLF) + CRLF;
}

const PRIORITY_LABEL = { 1: 'high', 2: 'medium', 3: 'low' };

/** Calendar for planner tasks (all-day, with planned minutes in the description) and exams (all-day). */
export function planToIcs({ tasks, exams, now = new Date() }) {
  const events = [];
  for (const x of exams) {
    events.push({
      uid: `exam-${x.id}@studyos`,
      summary: `Exam: ${x.name}`,
      description: x.notes || undefined,
      date: x.examDate,
      categories: ['Exam'],
      status: 'CONFIRMED',
    });
  }
  for (const t of tasks) {
    const details = [`${t.minutes} min`, `${PRIORITY_LABEL[t.priority] || 'medium'} priority`];
    if (t.subjectName) details.push(t.subjectName);
    if (t.conceptLabel) details.push(`Topic: ${t.conceptLabel}`);
    events.push({
      uid: `task-${t.id}@studyos`,
      summary: `${t.status === 'done' ? 'Done: ' : ''}${t.title}`,
      description: details.join('\n'),
      date: t.scheduledDate,
      categories: ['Study', t.kind].filter(Boolean),
      status: t.status === 'done' ? 'CONFIRMED' : 'TENTATIVE',
    });
  }
  return buildCalendar(events, { now });
}
