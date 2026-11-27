import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { config } from './config/env.js';
import { query, hasVector } from './config/db.js';
import { aiEnabled } from './services/ai/gemini.js';
import apiRouter from './routes/index.js';
import { errorHandler, notFoundHandler } from './middleware/errors.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));


export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  app.use(helmet({
    contentSecurityPolicy: {
      useDefaults: true,
      directives: {
        'script-src': ["'self'"],
        'img-src': ["'self'", 'data:', 'blob:', 'https:'],
        'worker-src': ["'self'", 'blob:'],
        'connect-src': ["'self'"],
        'frame-src': ['https://www.youtube.com', 'https://www.youtube-nocookie.com'],
        'font-src': ["'self'", 'data:'],
        'style-src': ["'self'", "'unsafe-inline'"],
      },
    },
    crossOriginEmbedderPolicy: false,
  }));
  app.use(cors({
    origin(origin, cb) {
      if (!origin || config.corsOrigins.includes(origin)) return cb(null, true);
      cb(null, false);
    },
  }));
  if (!config.isTest) {
    // One structured log line per API request: method, path (no query string, which may hold a token), status, duration
    app.use('/api', (req, res, next) => {
      const start = process.hrtime.bigint();
      res.on('finish', () => {
        const ms = Number(process.hrtime.bigint() - start) / 1e6;
        const line = { t: new Date().toISOString(), method: req.method, path: req.baseUrl + req.path, status: res.statusCode, ms: Math.round(ms), user: req.userId };
        (res.statusCode >= 500 ? console.error : console.log)(JSON.stringify(line));
      });
      next();
    });
  }
  app.use(express.json({ limit: '2mb' }));
  app.use(express.urlencoded({ extended: false, limit: '2mb' }));

  app.get('/api/health', async (req, res) => {
    let db = 'disconnected';
    try { await query('SELECT 1'); db = 'connected'; } catch { /* reported below */ }
    res.status(db === 'connected' ? 200 : 503).json({
      status: db === 'connected' ? 'ok' : 'error',
      db,
      ai: aiEnabled() ? 'enabled' : 'disabled',
      vector: db === 'connected' && (await hasVector()) ? 'pgvector' : 'fallback',
      time: new Date().toISOString(),
    });
  });

  app.use('/api', apiRouter);
  app.use('/api', notFoundHandler);

  const dist = path.join(__dirname, '../client/dist');
  if (fs.existsSync(dist)) {
    app.use(express.static(dist, { index: false, maxAge: config.isProd ? '7d' : 0 }));
    app.get('*', (req, res) => res.sendFile(path.join(dist, 'index.html')));
  }

  app.use(errorHandler);
  return app;
}
