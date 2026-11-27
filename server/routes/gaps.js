import { Router } from 'express';
import { z } from 'zod';
import { asyncHandler } from '../middleware/errors.js';
import { validate } from '../middleware/validate.js';
import { aiLimiter } from '../middleware/rateLimit.js';
import * as c from '../controllers/gapsController.js';

const router = Router();
const id = z.coerce.number().int().positive();
const params = z.object({ id });

router.get('/', asyncHandler(c.list));
router.post('/scan', asyncHandler(c.scan));

// Trace and heal questions may generate a question with the AI when none exists.
router.post('/:id/trace', aiLimiter, validate({
  params,
  body: z.object({
    tested: z.array(z.object({ conceptId: id, correct: z.boolean() })).max(50).default([]),
  }),
}), asyncHandler(c.trace));

router.get('/:id/heal-question', aiLimiter, validate({ params }), asyncHandler(c.healQuestion));
router.post('/:id/plan', validate({ params }), asyncHandler(c.plan));

export default router;
