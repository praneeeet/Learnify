// OpenRouter adapter implementing chat, JSON, streaming, and embeddings over OpenAI-compatible HTTP endpoints.
import { HttpError } from '../../middleware/errors.js';
import { config } from '../../config/env.js';

const BASE_URL = 'https://openrouter.ai/api/v1';

function headers() {
  return {
    Authorization: `Bearer ${config.ai.openrouterApiKey}`,
    'Content-Type': 'application/json',
    'HTTP-Referer': config.corsOrigins[0] || 'http://localhost:5173',
    'X-Title': 'Learnify',
  };
}

/** Convert Gemini-style { prompt, system, parts, history } into OpenAI/OpenRouter chat messages. */
export function buildMessages({ prompt, system, parts = [], history = [] }) {
  const messages = [];
  if (system) messages.push({ role: 'system', content: system });
  for (const h of history) {
    messages.push({ role: h.role === 'assistant' ? 'assistant' : 'user', content: h.content });
  }
  if (parts.length) {
    const content = [];
    for (const p of parts) {
      if (p.inlineData?.data && p.inlineData?.mimeType) {
        const { mimeType, data } = p.inlineData;
        const dataUrl = `data:${mimeType};base64,${data}`;
        if (mimeType.startsWith('image/')) {
          content.push({ type: 'image_url', image_url: { url: dataUrl } });
        } else {
          content.push({ type: 'file', file: { filename: mimeType === 'application/pdf' ? 'document.pdf' : 'attachment', file_data: dataUrl } });
        }
      } else if (p.fileData?.fileUri) {
        throw new HttpError(400, 'Direct YouTube URL watching requires a Gemini API key. Paste the transcript or use an article link instead.', { code: 'unsupported_media' });
      }
    }
    if (prompt) content.push({ type: 'text', text: prompt });
    messages.push({ role: 'user', content });
  } else if (prompt) {
    messages.push({ role: 'user', content: prompt });
  }
  return messages;
}

async function parseError(res) {
  const body = await res.text().catch(() => '');
  let msg = body;
  try {
    const j = JSON.parse(body);
    msg = j?.error?.message || j?.message || body;
  } catch { /* keep raw text */ }
  const err = new Error(msg || `OpenRouter HTTP ${res.status}`);
  err.status = res.status;
  return err;
}

const mapUsage = u => ({
  promptTokenCount: u?.prompt_tokens || 0,
  candidatesTokenCount: u?.completion_tokens || 0,
});

/** Non-streaming chat completion. */
export async function chatCompletion({ model, messages, temperature, maxOutputTokens, responseFormat, signal }) {
  const body = { model, messages };
  if (temperature !== undefined) body.temperature = temperature;
  if (maxOutputTokens !== undefined) body.max_tokens = maxOutputTokens;
  if (responseFormat) body.response_format = responseFormat;

  const res = await fetch(`${BASE_URL}/chat/completions`, {
    method: 'POST',
    headers: headers(),
    body: JSON.stringify(body),
    signal,
  });
  if (!res.ok) throw await parseError(res);
  const data = await res.json();
  const content = data?.choices?.[0]?.message?.content;
  const text = Array.isArray(content) ? content.map(c => c.text || '').join('') : (content || '');
  return { text: String(text).trim(), usage: mapUsage(data?.usage) };
}

/** Streaming SSE chat completion. */
export async function streamCompletion({ model, messages, temperature, onDelta, signal }) {
  const body = { model, messages, stream: true, stream_options: { include_usage: true } };
  if (temperature !== undefined) body.temperature = temperature;

  const res = await fetch(`${BASE_URL}/chat/completions`, {
    method: 'POST',
    headers: headers(),
    body: JSON.stringify(body),
    signal,
  });
  if (!res.ok) throw await parseError(res);
  if (!res.body) throw new Error('OpenRouter returned an empty stream');

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buf = '';
  let full = '';
  let usage = {};

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    let nl;
    while ((nl = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, nl).trim();
      buf = buf.slice(nl + 1);
      if (!line.startsWith('data:')) continue;
      const payload = line.slice(5).trim();
      if (!payload || payload === '[DONE]') continue;
      try {
        const parsed = JSON.parse(payload);
        if (parsed.usage) usage = mapUsage(parsed.usage);
        const delta = parsed?.choices?.[0]?.delta?.content;
        if (delta) {
          full += delta;
          onDelta?.(delta);
        }
      } catch { /* ignore partial/keepalive SSE payloads */ }
    }
  }
  return { text: full.trim(), usage };
}

/** Embeddings over OpenRouter /embeddings endpoint. */
export async function embedOpenRouter({ model, texts, dimensions, signal }) {
  const res = await fetch(`${BASE_URL}/embeddings`, {
    method: 'POST',
    headers: headers(),
    body: JSON.stringify({ model, input: texts, dimensions }),
    signal,
  });
  if (!res.ok) throw await parseError(res);
  const data = await res.json();
  const rows = (data?.data || []).slice().sort((a, b) => (a.index ?? 0) - (b.index ?? 0));
  return rows.map(r => r.embedding);
}
