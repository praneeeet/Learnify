import { Router } from 'express';
import { z } from 'zod';
import { asyncHandler } from '../middleware/errors.js';
import { validate } from '../middleware/validate.js';
import { aiLimiter } from '../middleware/rateLimit.js';
import * as c from '../controllers/practiceController.js';

const router = Router();
const optId = z.preprocess(v => (v === '' ? undefined : v), z.coerce.number().int().positive().nullable().optional());

router.post('/feynman', aiLimiter, validate({
  body: z.object({
    topic: z.string().trim().min(2).max(200),
    explanation: z.string().trim().min(20, 'Write at least a few sentences').max(8000),
    conceptId: optId,
  }),
}), asyncHandler(c.feynman));

export default router;
