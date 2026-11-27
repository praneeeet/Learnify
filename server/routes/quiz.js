import { Router } from 'express';
import { z } from 'zod';
import { asyncHandler } from '../middleware/errors.js';
import { validate } from '../middleware/validate.js';
import { aiLimiter } from '../middleware/rateLimit.js';
import * as c from '../controllers/quizController.js';

const router = Router();
const id = z.coerce.number().int().positive();
const optId = z.preprocess(v => (v === '' ? undefined : v), id.nullable().optional());
const flag = z.enum(['0', '1', 'true', 'false']).optional().transform(v => v === '1' || v === 'true');

router.get('/questions', validate({
  query: z.object({
    subjectId: optId, conceptId: optId, materialId: optId, weakFirst: flag,
    limit: z.coerce.number().int().min(1).max(100).default(20),
  }),
}), asyncHandler(c.list));

router.post('/generate', aiLimiter, validate({
  body: z.object({
    subjectId: optId,
    conceptId: optId,
    materialId: optId,
    topic: z.string().trim().min(2).max(200).optional(),
    source: z.enum(['materials', 'outside']).default('materials'),
    count: z.coerce.number().int().min(1).max(10).default(5),
  }),
}), asyncHandler(c.generate));

// No aiLimiter here: answering quickly must not be throttled. The only AI use is one call per *new* misconception
// (bounded by questions × options) and it falls back to derived text on any AI error, including the daily quota.
router.post('/attempts', validate({
  body: z.object({
    questionId: id,
    selectedIndex: z.coerce.number().int().min(0).max(9),
    confidence: z.coerce.number().int().min(1).max(3).nullable().optional(),
    responseMs: z.coerce.number().int().min(0).max(3_600_000).nullable().optional(),
    context: z.enum(['practice', 'diagnostic', 'heal', 'mock']).default('practice'),
  }),
}), asyncHandler(c.attempt));

router.delete('/questions/:id', validate({ params: z.object({ id }) }), asyncHandler(c.remove));

export default router;
