import rateLimit from 'express-rate-limit';
import { config } from '../config/env.js';

const opts = (windowMs, limit, message) => ({
  windowMs,
  limit: config.isTest ? 10_000 : limit,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  keyGenerator: req => (req.userId ? `u${req.userId}` : rateLimit.ipKeyGenerator ? rateLimit.ipKeyGenerator(req.ip) : req.ip),
  handler: (req, res) => res.status(429).json({ error: { message, code: 'rate_limited' } }),
});

export const authLimiter = rateLimit(opts(15 * 60 * 1000, 30, 'Too many sign-in attempts. Try again in a few minutes.'));
export const apiLimiter = rateLimit(opts(60 * 1000, 300, 'Too many requests. Slow down a little.'));
/** For endpoints that call the AI model. */
export const aiLimiter = rateLimit(opts(60 * 1000, 20, 'Too many AI requests. Wait a minute and try again.'));
