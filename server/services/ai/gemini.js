// Single entry point for every AI call: text, JSON, streaming, embeddings, web search.
// Supports Google Gemini (@google/genai) and OpenRouter (openrouter.js).
// Handles: missing key (503), per-user daily quota (429), timeouts, usage accounting.
import { GoogleGenAI } from '@google/genai';
import { config } from '../../config/env.js';
import { query } from '../../config/db.js';
import { HttpError } from '../../middleware/errors.js';
import { buildMessages, chatCompletion, streamCompletion, embedOpenRouter } from './openrouter.js';

export class AIUnavailableError extends HttpError {
  constructor(message = 'AI features are not available: set GEMINI_API_KEY or OPENROUTER_API_KEY in .env') {
    super(503, message, { code: 'ai_unavailable' });
  }
}

const useOpenRouter = config.ai.provider === 'openrouter' && Boolean(config.ai.openrouterApiKey) && !config.ai.disabled;
const client = !useOpenRouter && config.ai.apiKey && !config.ai.disabled ? new GoogleGenAI({ apiKey: config.ai.apiKey }) : null;

export const aiEnabled = () => Boolean(client) || useOpenRouter;
const modelFor = tier => (tier === 'fast' ? config.ai.fastModel : config.ai.chatModel);
const orModelFor = tier => (tier === 'fast' ? config.ai.openrouterFastModel : config.ai.openrouterChatModel);

// Some models reject thinkingConfig; remember per model and retry without it.
const noThinking = new Set();
const thinkingFor = tier => ({ thinkingLevel: tier === 'fast' ? 'MINIMAL' : 'LOW' });

function requireClient() {
  if (!client) throw new AIUnavailableError();
  return client;
}
function requireAI() {
  if (!aiEnabled()) throw new AIUnavailableError();
}

// --- Global pacing: free-tier keys allow only a few requests per minute. ---
const RPM = Math.max(1, parseInt(process.env.AI_RPM || '12', 10));
const SPACING_MS = Math.ceil(60000 / RPM);
let nextSlot = 0;
async function pace() {
  const now = Date.now();
  const wait = Math.max(0, nextSlot - now);
  nextSlot = Math.max(now, nextSlot) + SPACING_MS;
  if (wait > 0) await new Promise(r => setTimeout(r, wait));
}

const sleep = ms => new Promise(r => setTimeout(r, ms));
// Per-day quotas (or features with no quota at all) are not worth retrying; per-minute limits are.
const isDailyQuota = err => err?.status === 429 && /PerDay|limit: 0\b/i.test(err?.message || '');

// When a model's daily quota runs out (free tier: gemini-3.5-flash allows ~20/day), use the fast model instead.
const exhaustedUntil = new Map();
function pickModel(tier) {
  const primary = modelFor(tier);
  return (exhaustedUntil.get(primary) || 0) > Date.now() ? config.ai.fastModel : primary;
}
async function withModelFallback(tier, run) {
  const model = pickModel(tier);
  try {
    return await run(model);
  } catch (err) {
    if (!isDailyQuota(err)) throw err;
    exhaustedUntil.set(model, Date.now() + 60 * 60 * 1000); // re-check in an hour
    if (model === config.ai.fastModel) throw err;
    console.warn(`[ai] daily quota reached for ${model}; using ${config.ai.fastModel} for the next hour`);
    return run(config.ai.fastModel);
  }
}

/** Run fn with pacing and retry on 429/503 (exponential backoff, honours retryDelay hints). */
async function withRetry(fn, { retries = 3 } = {}) {
  for (let attempt = 0; ; attempt++) {
    await pace();
    try {
      return await fn();
    } catch (err) {
      const status = err?.status;
      const retriable = (status === 429 && !isDailyQuota(err)) || status === 503 || status === 500;
      if (!retriable || attempt >= retries) throw err;
      const hint = /retry in ([\d.]+)s/i.exec(err?.message || '') || /"retryDelay":\s*"(\d+)s"/.exec(err?.message || '');
      const delay = hint ? Math.min(60000, parseFloat(hint[1]) * 1000 + 500) : 4000 * 2 ** attempt;
      if (!config.isTest) console.warn(`[ai] ${status} from Gemini, retrying in ${Math.round(delay / 1000)}s`);
      await sleep(delay);
    }
  }
}

async function checkQuota(userId) {
  if (!userId) return;
  const r = await query('SELECT requests FROM ai_usage WHERE user_id = $1 AND day = CURRENT_DATE', [userId]);
  if ((r.rows[0]?.requests || 0) >= config.ai.dailyQuota) {
    throw new HttpError(429, `Daily AI limit reached (${config.ai.dailyQuota} requests). It resets tomorrow.`, { code: 'ai_quota' });
  }
}

async function recordUsage(userId, usage) {
  if (!userId) return;
  await query(
    `INSERT INTO ai_usage (user_id, day, requests, tokens_in, tokens_out) VALUES ($1, CURRENT_DATE, 1, $2, $3)
     ON CONFLICT (user_id, day) DO UPDATE SET requests = ai_usage.requests + 1,
       tokens_in = ai_usage.tokens_in + EXCLUDED.tokens_in, tokens_out = ai_usage.tokens_out + EXCLUDED.tokens_out`,
    [userId, usage?.promptTokenCount || 0, usage?.candidatesTokenCount || 0]
  ).catch(err => console.warn('[ai] usage record failed:', err.message));
}

function toAIError(err) {
  if (err instanceof HttpError) return err;
  const status = err?.status || err?.code;
  if (status === 401 || status === 403) return new HttpError(502, 'The AI API key was rejected. Check your key in .env.', { code: 'ai_auth_error' });
  if (status === 402) return new HttpError(402, 'Insufficient OpenRouter credits for this model. Use a free model (e.g. openrouter/free) or add credits.', { code: 'ai_credits' });
  if (isDailyQuota(err)) return new HttpError(429, "Today's AI quota for this API key is used up. It resets tomorrow, or use a paid key.", { code: 'ai_quota_exhausted' });
  if (status === 429) return new HttpError(429, 'The AI service is busy (rate limit). Try again shortly.', { code: 'ai_rate_limited' });
  if (err?.name === 'AbortError' || /aborted|timed? ?out/i.test(err?.message || '')) return new HttpError(504, 'The AI took too long to respond. Try again.', { code: 'ai_timeout' });
  console.warn('[ai] request failed:', err?.message);
  return new HttpError(502, 'The AI service returned an error. Try again.', { code: 'ai_error' });
}

function parseJsonResponse(raw) {
  const cleaned = (raw || '').trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
  try {
    return JSON.parse(cleaned);
  } catch {
    const m = cleaned.match(/[[{][\s\S]*[\]}]/);
    if (m) {
      try { return JSON.parse(m[0]); } catch { /* fall through */ }
    }
    throw new HttpError(502, 'The AI returned malformed data. Try again.', { code: 'ai_bad_json' });
  }
}

/** Build `contents` from a prompt string and optional extra parts (e.g. filePart / youtubePart) and chat history. */
function buildContents({ prompt, parts = [], history = [] }) {
  const contents = history.map(h => ({ role: h.role === 'assistant' ? 'model' : 'user', parts: [{ text: h.content }] }));
  contents.push({ role: 'user', parts: [...parts, ...(prompt ? [{ text: prompt }] : [])] });
  return contents;
}

async function callGenerate({ tier, contents, cfg, signal }) {
  const ai = requireClient();
  const base = { ...cfg, abortSignal: signal };
  return withModelFallback(tier, async model => {
    if (!noThinking.has(model)) {
      try {
        return await withRetry(() => ai.models.generateContent({ model, contents, config: { ...base, thinkingConfig: thinkingFor(tier) } }));
      } catch (err) {
        if (err?.status === 400 && /thinking/i.test(err?.message || '')) noThinking.add(model);
        else throw err;
      }
    }
    return withRetry(() => ai.models.generateContent({ model, contents, config: base }));
  });
}

/**
 * Plain text generation.
 * @param {{userId?:number, prompt?:string, system?:string, parts?:object[], history?:{role:string,content:string}[],
 *          tier?:'chat'|'fast', temperature?:number, maxOutputTokens?:number}} opts
 * @returns {Promise<{text:string, usage:object}>}
 */
export async function generateText({ userId, prompt, system, parts, history, tier = 'chat', temperature, maxOutputTokens }) {
  requireAI();
  await checkQuota(userId);
  const signal = AbortSignal.timeout(config.ai.timeoutMs);
  try {
    if (useOpenRouter) {
      const messages = buildMessages({ prompt, system, parts, history });
      const res = await withRetry(() => chatCompletion({
        model: orModelFor(tier), messages, temperature, maxOutputTokens, signal,
      }));
      await recordUsage(userId, res.usage);
      return { text: res.text, usage: res.usage };
    }
    const res = await callGenerate({
      tier,
      contents: buildContents({ prompt, parts, history }),
      cfg: { systemInstruction: system, temperature, maxOutputTokens },
      signal,
    });
    await recordUsage(userId, res.usageMetadata);
    return { text: (res.text || '').trim(), usage: res.usageMetadata || {} };
  } catch (err) {
    throw toAIError(err);
  }
}

/**
 * Structured JSON output. `schema` is a JSON Schema object (type/properties/items/required).
 * @returns {Promise<any>} parsed JSON
 */
export async function generateJSON({ userId, prompt, system, parts, schema, tier = 'fast', temperature = 0.2 }) {
  requireAI();
  await checkQuota(userId);
  const signal = AbortSignal.timeout(config.ai.timeoutMs);
  if (useOpenRouter) {
    const jsonSystem = `${system ? `${system}\n\n` : ''}Return strictly valid JSON only with no markdown fences or commentary.`;
    const messages = buildMessages({ prompt, system: jsonSystem, parts });
    const model = orModelFor(tier);
    const responseFormat = schema ? { type: 'json_schema', json_schema: { name: 'response', strict: false, schema } } : { type: 'json_object' };
    let res;
    try {
      res = await withRetry(() => chatCompletion({ model, messages, temperature, responseFormat, signal }));
    } catch (err) {
      if (err?.status === 400) {
        try {
          res = await withRetry(() => chatCompletion({ model, messages, temperature, signal }));
        } catch (err2) {
          throw toAIError(err2);
        }
      } else {
        throw toAIError(err);
      }
    }
    await recordUsage(userId, res.usage);
    return parseJsonResponse(res.text);
  }
  let res;
  try {
    res = await callGenerate({
      tier,
      contents: buildContents({ prompt, parts }),
      cfg: { systemInstruction: system, temperature, responseMimeType: 'application/json', ...(schema ? { responseJsonSchema: schema } : {}) },
      signal,
    });
  } catch (err) {
    throw toAIError(err);
  }
  await recordUsage(userId, res.usageMetadata);
  return parseJsonResponse(res.text);
}

/**
 * Streaming text. Calls onDelta(text) for each chunk; resolves with the full text.
 */
export async function streamText({ userId, prompt, system, parts, history, tier = 'chat', temperature, onDelta, signal }) {
  requireAI();
  await checkQuota(userId);
  const abort = signal ? AbortSignal.any([signal, AbortSignal.timeout(config.ai.timeoutMs)]) : AbortSignal.timeout(config.ai.timeoutMs);
  if (useOpenRouter) {
    try {
      const messages = buildMessages({ prompt, system, parts, history });
      const res = await withRetry(() => streamCompletion({ model: orModelFor(tier), messages, temperature, onDelta, signal: abort }));
      await recordUsage(userId, res.usage);
      return res.text;
    } catch (err) {
      throw toAIError(err);
    }
  }
  const ai = requireClient();
  const cfg = { systemInstruction: system, temperature, abortSignal: abort };
  let full = '';
  let usage = {};
  try {
    // Opening the stream is where quota errors surface, so model fallback wraps only that step
    const stream = await withModelFallback(tier, async model => {
      try {
        return await withRetry(() => ai.models.generateContentStream({
          model, contents: buildContents({ prompt, parts, history }),
          config: noThinking.has(model) ? cfg : { ...cfg, thinkingConfig: thinkingFor(tier) },
        }));
      } catch (err) {
        if (err?.status === 400 && /thinking/i.test(err?.message || '')) {
          noThinking.add(model);
          return withRetry(() => ai.models.generateContentStream({ model, contents: buildContents({ prompt, parts, history }), config: cfg }));
        }
        throw err;
      }
    });
    for await (const chunk of stream) {
      const t = chunk.text || '';
      if (chunk.usageMetadata) usage = chunk.usageMetadata;
      if (t) { full += t; onDelta?.(t); }
    }
  } catch (err) {
    throw toAIError(err);
  }
  await recordUsage(userId, usage);
  return full.trim();
}

/**
 * Embeddings (768 dims). Batches of 100. Does not count against the user's request quota per item;
 * one quota unit is recorded per call.
 * @param {string[]} texts
 * @param {{taskType?:'RETRIEVAL_DOCUMENT'|'RETRIEVAL_QUERY'|'SEMANTIC_SIMILARITY', userId?:number}} opts
 * @returns {Promise<number[][]>}
 */
export async function embedTexts(texts, { taskType = 'RETRIEVAL_DOCUMENT', userId } = {}) {
  requireAI();
  if (!texts.length) return [];
  if (useOpenRouter) {
    if (!config.ai.openrouterEmbedModel) {
      throw new HttpError(503, 'Embeddings are disabled for OpenRouter (OPENROUTER_EMBED_MODEL not set); using keyword search.', { code: 'embed_unavailable' });
    }
    const out = [];
    try {
      for (let i = 0; i < texts.length; i += 100) {
        const batch = texts.slice(i, i + 100).map(t => (t || ' ').slice(0, 8000));
        const vecs = await withRetry(() => embedOpenRouter({
          model: config.ai.openrouterEmbedModel,
          texts: batch,
          dimensions: config.ai.embedDim,
          signal: AbortSignal.timeout(config.ai.timeoutMs),
        }));
        for (const v of vecs) out.push(normalize(v));
      }
    } catch (err) {
      throw toAIError(err);
    }
    await recordUsage(userId, { promptTokenCount: 0, candidatesTokenCount: 0 });
    return out;
  }
  const ai = requireClient();
  const out = [];
  try {
    for (let i = 0; i < texts.length; i += 100) {
      const batch = texts.slice(i, i + 100).map(t => (t || ' ').slice(0, 8000));
      const res = await withRetry(() => ai.models.embedContent({
        model: config.ai.embedModel,
        contents: batch,
        config: { taskType, outputDimensionality: config.ai.embedDim, abortSignal: AbortSignal.timeout(config.ai.timeoutMs) },
      }));
      for (const e of res.embeddings) out.push(normalize(e.values));
    }
  } catch (err) {
    throw toAIError(err);
  }
  await recordUsage(userId, { promptTokenCount: 0, candidatesTokenCount: 0 });
  return out;
}

export const embedQuery = async (text, { userId } = {}) => (await embedTexts([text], { taskType: 'RETRIEVAL_QUERY', userId }))[0];

function normalize(v) {
  let n = 0;
  for (const x of v) n += x * x;
  n = Math.sqrt(n) || 1;
  return v.map(x => x / n);
}

/**
 * Google Search grounded answer. Returns the model's text and the web sources it used.
 * Throws HttpError code 'search_unavailable' when the API key has no Search-grounding quota
 * (free tier) — callers should fall back to search links.
 * @returns {Promise<{text:string, sources:{title:string,url:string}[]}>}
 */
let searchDisabledUntil = 0;
export async function searchWeb({ userId, prompt, system, tier = 'chat' }) {
  requireAI();
  if (useOpenRouter) throw new HttpError(503, 'Web search grounding requires a paid Gemini key', { code: 'search_unavailable' });
  const ai = requireClient();
  if (Date.now() < searchDisabledUntil) throw new HttpError(503, 'Web search is not available for this API key', { code: 'search_unavailable' });
  await checkQuota(userId);
  try {
    await pace();
    const res = await ai.models.generateContent({
      model: pickModel(tier),
      contents: prompt,
      config: { systemInstruction: system, tools: [{ googleSearch: {} }], abortSignal: AbortSignal.timeout(config.ai.timeoutMs) },
    }).catch(err => {
      if (err?.status === 429 || err?.status === 403) {
        searchDisabledUntil = Date.now() + 60 * 60 * 1000;
        throw new HttpError(503, 'Web search is not available for this API key', { code: 'search_unavailable' });
      }
      throw err;
    });
    await recordUsage(userId, res.usageMetadata);
    const chunks = res.candidates?.[0]?.groundingMetadata?.groundingChunks || [];
    const seen = new Set();
    const sources = [];
    for (const c of chunks) {
      const url = c.web?.uri;
      if (url && !seen.has(url)) { seen.add(url); sources.push({ title: c.web.title || url, url }); }
    }
    return { text: (res.text || '').trim(), sources };
  } catch (err) {
    throw toAIError(err);
  }
}

/** Inline file part (PDF, image) for multimodal prompts. */
export const filePart = (buffer, mimeType) => ({ inlineData: { data: Buffer.from(buffer).toString('base64'), mimeType } });
/** YouTube video part (Gemini can watch public YouTube URLs). */
export const youtubePart = url => ({ fileData: { fileUri: url, mimeType: 'video/*' } });
