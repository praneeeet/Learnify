import dotenv from 'dotenv';
import crypto from 'crypto';

dotenv.config({ quiet: true });

const isProd = process.env.NODE_ENV === 'production';
const isTest = process.env.NODE_ENV === 'test' || process.env.VITEST === 'true';

let jwtSecret = process.env.JWT_SECRET;
if (!jwtSecret || jwtSecret.length < 32) {
  if (isProd) throw new Error('JWT_SECRET must be set to at least 32 characters in production');
  if (!isTest) console.warn('[config] JWT_SECRET missing or short; using a random secret (sessions reset on restart).');
  jwtSecret = crypto.randomBytes(48).toString('hex');
}

const int = (v, d) => (v === undefined || v === '' || Number.isNaN(parseInt(v, 10)) ? d : parseInt(v, 10));

const rawGeminiKey = (process.env.GEMINI_API_KEY || '').trim();
const rawOpenRouterKey = (process.env.OPENROUTER_API_KEY || '').trim();
const detectedOpenRouter = rawOpenRouterKey || (rawGeminiKey.startsWith('sk-or-') ? rawGeminiKey : '');
const aiProvider = (process.env.AI_PROVIDER || (detectedOpenRouter ? 'openrouter' : 'gemini')).toLowerCase();

export const config = {
  isProd,
  isTest,
  port: int(process.env.PORT, 5000),
  corsOrigins: (process.env.CORS_ORIGINS || 'http://localhost:5173,http://127.0.0.1:5173')
    .split(',').map(s => s.trim()).filter(Boolean),
  db: {
    host: process.env.DB_HOST || 'localhost',
    port: int(process.env.DB_PORT, 5432),
    user: process.env.DB_USER || 'postgres',
    password: process.env.DB_PASSWORD || '',
    database: process.env.DB_NAME || 'studyos_db',
    max: int(process.env.DB_POOL_MAX, 10),
  },
  jwtSecret,
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '14d',
  ai: {
    provider: aiProvider,
    apiKey: aiProvider === 'gemini' ? rawGeminiKey : '',
    openrouterApiKey: aiProvider === 'openrouter' ? detectedOpenRouter : '',
    disabled: process.env.AI_DISABLED === '1',
    chatModel: process.env.CHAT_MODEL || 'gemini-3.5-flash',
    fastModel: process.env.FAST_MODEL || 'gemini-3.5-flash-lite',
    embedModel: process.env.EMBED_MODEL || 'gemini-embedding-001',
    openrouterChatModel: process.env.OPENROUTER_CHAT_MODEL || (process.env.CHAT_MODEL?.includes('/') ? process.env.CHAT_MODEL : 'openrouter/free'),
    openrouterFastModel: process.env.OPENROUTER_FAST_MODEL || (process.env.FAST_MODEL?.includes('/') ? process.env.FAST_MODEL : 'openrouter/free'),
    openrouterEmbedModel: (process.env.OPENROUTER_EMBED_MODEL || '').trim(),
    embedDim: 768,
    dailyQuota: int(process.env.AI_DAILY_QUOTA, 200),
    timeoutMs: int(process.env.AI_TIMEOUT_MS, 90000),
  },
  uploadsDir: process.env.UPLOADS_DIR || 'uploads',
  maxUploadMb: int(process.env.MAX_UPLOAD_MB, 50),
  startWorkers: process.env.START_WORKERS !== '0',
};
