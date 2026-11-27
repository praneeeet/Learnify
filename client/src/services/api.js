// StudyOS API client. Mirrors docs/API.md. Every function returns the parsed JSON body or throws ApiError.

const BASE = '/api';
const TOKEN_KEY = 'studyos_token';

export class ApiError extends Error {
  constructor(status, message, code, details) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export const getToken = () => {
  try { return localStorage.getItem(TOKEN_KEY) || ''; } catch { return ''; }
};
export const setToken = token => {
  try { token ? localStorage.setItem(TOKEN_KEY, token) : localStorage.removeItem(TOKEN_KEY); } catch { /* private mode */ }
};

// Called on any 401 so the app can sign the user out (set by AuthProvider)
let onUnauthorized = () => {};
export const setUnauthorizedHandler = fn => { onUnauthorized = fn; };

function qs(params = {}) {
  const s = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined || v === null || v === '') continue;
    s.set(k, typeof v === 'boolean' ? (v ? '1' : '0') : String(v));
  }
  const str = s.toString();
  return str ? `?${str}` : '';
}

export async function request(path, { method = 'GET', body, headers = {}, signal, raw = false } = {}) {
  const token = getToken();
  const h = { ...headers };
  const isForm = typeof FormData !== 'undefined' && body instanceof FormData;
  if (body !== undefined && !isForm) h['Content-Type'] = 'application/json';
  if (token) h.Authorization = `Bearer ${token}`;
  let res;
  try {
    res = await fetch(`${BASE}${path}`, {
      method, headers: h, signal,
      body: body === undefined ? undefined : isForm ? body : JSON.stringify(body),
    });
  } catch (err) {
    if (err.name === 'AbortError') throw err;
    throw new ApiError(0, 'Cannot reach the Learnify server. Is it running?', 'network');
  }
  if (res.status === 401 && token) onUnauthorized();
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new ApiError(res.status, data?.error?.message || `Request failed (${res.status})`, data?.error?.code, data?.error?.details);
  }
  if (raw) return res;
  if (res.status === 204) return {};
  const type = res.headers.get('content-type') || '';
  return type.includes('application/json') ? res.json() : res.text();
}

const get = (p, params, opts) => request(p + qs(params), opts);
const post = (p, body, opts) => request(p, { ...opts, method: 'POST', body: body ?? {} });
const patch = (p, body) => request(p, { method: 'PATCH', body: body ?? {} });
const put = (p, body) => request(p, { method: 'PUT', body: body ?? {} });
const del = (p, body) => request(p, { method: 'DELETE', body });

/** URL for <a href> downloads / PDF.js that need auth (token in query). */
export const authedUrl = (path, params = {}) => `${BASE}${path}${qs({ ...params, token: getToken() })}`;

/**
 * POST to an SSE endpoint and call handlers for each event.
 * @param {string} path
 * @param {object} body
 * @param {{onCitations?:Function, onDelta?:Function, onDone?:Function, onError?:Function, signal?:AbortSignal}} handlers
 */
export async function streamPost(path, body, { onCitations, onDelta, onDone, onError, signal } = {}) {
  const res = await request(path, { method: 'POST', body, raw: true, signal, headers: { Accept: 'text/event-stream' } });
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buf = '';
  const handleBlock = block => {
    if (!block.trim()) return;
    let event = 'message';
    let data = '';
    for (const line of block.replace(/\r/g, '').split('\n')) {
      if (line.startsWith('event:')) event = line.slice(6).trim();
      else if (line.startsWith('data:')) data += line.slice(5).trim();
    }
    let parsed = null;
    try { parsed = data ? JSON.parse(data) : null; } catch { parsed = data; }
    if (event === 'citations') onCitations?.(parsed);
    else if (event === 'delta') onDelta?.(parsed?.text ?? '');
    else if (event === 'done') onDone?.(parsed);
    else if (event === 'error') onError?.(parsed);
  };
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    let idx;
    while ((idx = buf.indexOf('\n\n')) >= 0) {
      handleBlock(buf.slice(0, idx));
      buf = buf.slice(idx + 2);
    }
  }
  // A final event without the trailing blank line
  handleBlock(buf + decoder.decode());
}

// ---------------------------------------------------------------- A. Account & core
export const auth = {
  register: data => post('/auth/register', data),
  login: data => post('/auth/login', data),
  demo: () => post('/auth/demo'),
};
export const me = {
  get: () => get('/me'),
  update: data => patch('/me', data),
  changePassword: data => post('/me/password', data),
  xp: () => get('/me/xp'),
  exportUrl: () => authedUrl('/me/export'),
  remove: password => del('/me', { password }),
};
export const subjects = {
  list: () => get('/subjects'),
  create: data => post('/subjects', data),
  update: (id, data) => patch(`/subjects/${id}`, data),
  remove: id => del(`/subjects/${id}`),
};
export const exams = {
  list: () => get('/exams'),
  create: data => post('/exams', data),
  update: (id, data) => patch(`/exams/${id}`, data),
  remove: id => del(`/exams/${id}`),
};
export const tasks = {
  list: params => get('/tasks', params),
  create: data => post('/tasks', data),
  update: (id, data) => patch(`/tasks/${id}`, data),
  remove: id => del(`/tasks/${id}`),
};
export const sessions = {
  create: data => post('/sessions', data),
  list: params => get('/sessions', params),
};
export const notifications = {
  list: () => get('/notifications'),
  read: id => post(`/notifications/${id}/read`),
  readAll: () => post('/notifications/read-all'),
};

// ---------------------------------------------------------------- B. Materials, RAG, notes, chat
export const materials = {
  list: params => get('/materials', params),
  get: id => get(`/materials/${id}`),
  upload: (file, { subjectId, kind } = {}) => {
    const fd = new FormData();
    fd.append('file', file);
    if (subjectId) fd.append('subjectId', subjectId);
    if (kind) fd.append('kind', kind);
    return request('/materials/upload', { method: 'POST', body: fd });
  },
  addLink: data => post('/materials/link', data),
  update: (id, data) => patch(`/materials/${id}`, data),
  remove: id => del(`/materials/${id}`),
  reingest: id => post(`/materials/${id}/reingest`),
  fileUrl: id => authedUrl(`/materials/${id}/file`),
  fetchFile: id => request(`/materials/${id}/file`, { raw: true }).then(r => r.arrayBuffer()),
  content: id => get(`/materials/${id}/content`),
  highlights: id => get(`/materials/${id}/highlights`),
  addHighlight: (id, data) => post(`/materials/${id}/highlights`, data),
  trackReading: (id, data) => post(`/materials/${id}/reading`, data),
  reading: id => get(`/materials/${id}/reading`),
  checkpoint: (id, page) => post(`/materials/${id}/checkpoint`, { page }),
};
export const reader = {
  removeHighlight: id => del(`/reader/highlights/${id}`),
  explain: data => post('/reader/explain', data),
  flashcard: data => post('/reader/flashcard', data),
  clip: data => post('/reader/clip', data),
};
export const notes = {
  list: params => get('/notes', params),
  get: id => get(`/notes/${id}`),
  create: data => post('/notes', data),
  update: (id, data) => patch(`/notes/${id}`, data),
  remove: id => del(`/notes/${id}`),
  addBlock: (id, data) => post(`/notes/${id}/blocks`, data),
  updateBlock: (id, blockId, data) => patch(`/notes/${id}/blocks/${blockId}`, data),
  removeBlock: (id, blockId) => del(`/notes/${id}/blocks/${blockId}`),
  reorder: (id, blockIds) => put(`/notes/${id}/blocks/order`, { blockIds }),
  summarize: id => post(`/notes/${id}/summarize`),
  flashcards: id => post(`/notes/${id}/flashcards`),
};
export const chat = {
  history: params => get('/chat/history', params),
  send: data => post('/chat', data),
  stream: (data, handlers) => streamPost('/chat/stream', data, handlers),
  clear: params => request(`/chat/history${qs(params)}`, { method: 'DELETE' }),
};
export const search = q => get('/search', { q });
export const resources = {
  forConcept: conceptId => get('/resources', { conceptId }),
  add: data => post('/resources/add', data),
};

// ---------------------------------------------------------------- C. Practice & diagnosis
export const flashcards = {
  list: params => get('/flashcards', params),
  create: data => post('/flashcards', data),
  update: (id, data) => patch(`/flashcards/${id}`, data),
  remove: id => del(`/flashcards/${id}`),
  review: (id, data) => post(`/flashcards/${id}/review`, data),
  ankiUrl: () => authedUrl('/flashcards/export/anki'),
};
export const quiz = {
  questions: params => get('/quiz/questions', params),
  generate: data => post('/quiz/generate', data),
  attempt: data => post('/quiz/attempts', data),
  remove: id => del(`/quiz/questions/${id}`),
};
export const practice = {
  feynman: data => post('/practice/feynman', data),
};
export const mockExams = {
  list: () => get('/mock-exams'),
  start: data => post('/mock-exams', data),
  submit: (id, answers) => post(`/mock-exams/${id}/submit`, { answers }),
};
export const gaps = {
  overview: () => get('/gaps'),
  scan: () => post('/gaps/scan'),
  trace: (id, tested) => post(`/gaps/${id}/trace`, { tested }),
  healQuestion: id => get(`/gaps/${id}/heal-question`),
  plan: id => post(`/gaps/${id}/plan`),
};
export const misconceptions = {
  update: (id, data) => patch(`/misconceptions/${id}`, data),
};
export const concepts = {
  graph: params => get('/concepts/graph', params),
  get: id => get(`/concepts/${id}`),
  create: data => post('/concepts', data),
  update: (id, data) => patch(`/concepts/${id}`, data),
  remove: id => del(`/concepts/${id}`),
  addPrerequisite: (id, prereqId) => post(`/concepts/${id}/prerequisites`, { prereqId }),
  removePrerequisite: edgeId => del(`/concepts/prerequisites/${edgeId}`),
};
export const pastPapers = {
  list: () => get('/past-papers'),
  get: id => get(`/past-papers/${id}`),
  upload: (file, { title, year, subjectId } = {}) => {
    const fd = new FormData();
    fd.append('file', file);
    if (title) fd.append('title', title);
    if (year) fd.append('year', year);
    if (subjectId) fd.append('subjectId', subjectId);
    return request('/past-papers', { method: 'POST', body: fd });
  },
  createFromText: data => post('/past-papers', data),
  remove: id => del(`/past-papers/${id}`),
  topicWeights: params => get('/past-papers/topic-weights', params),
};
export const answers = {
  grade: ({ question, marks, answerText, image, conceptId, paperQuestionId }) => {
    const fd = new FormData();
    fd.append('question', question);
    fd.append('marks', String(marks));
    if (answerText) fd.append('answerText', answerText);
    if (image) fd.append('image', image);
    if (conceptId) fd.append('conceptId', conceptId);
    if (paperQuestionId) fd.append('paperQuestionId', paperQuestionId);
    return request('/answers/grade', { method: 'POST', body: fd });
  },
  list: () => get('/answers'),
};

// ---------------------------------------------------------------- D. Planner, forecast, dashboard, analytics
export const dashboard = () => get('/dashboard');
export const planner = {
  get: params => get('/planner', params),
  generate: data => post('/planner/generate', data),
  rebalance: () => post('/planner/rebalance'),
  priorities: params => get('/planner/priorities', params),
  icsUrl: params => authedUrl('/planner/ics', params),
};
export const forecast = params => get('/forecast', params);
export const analytics = params => get('/analytics', params);
