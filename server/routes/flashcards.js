import { Router } from 'express';
import { z } from 'zod';
import { asyncHandler } from '../middleware/errors.js';
import { validate } from '../middleware/validate.js';
import * as c from '../controllers/flashcardsController.js';

const router = Router();
const id = z.coerce.number().int().positive();
const optId = z.preprocess(v => (v === '' ? undefined : v), id.nullable().optional());
const flag = z.enum(['0', '1', 'true', 'false']).optional().transform(v => v === '1' || v === 'true');
const params = z.object({ id });
const text = max => z.string().trim().min(1).max(max);

router.get('/', validate({
  query: z.object({ due: flag, subjectId: optId, conceptId: optId, limit: z.coerce.number().int().min(1).max(500).default(200) }),
}), asyncHandler(c.list));

router.get('/export/anki', asyncHandler(c.exportAnki));

router.post('/', validate({
  body: z.object({ front: text(2000), back: text(4000), subjectId: optId, conceptId: optId }),
}), asyncHandler(c.create));

router.patch('/:id', validate({
  params,
  body: z.object({ front: text(2000).optional(), back: text(4000).optional(), subjectId: optId, conceptId: optId }),
}), asyncHandler(c.update));

router.delete('/:id', validate({ params }), asyncHandler(c.remove));

router.post('/:id/review', validate({
  params,
  body: z.object({
    rating: z.coerce.number().int().min(1).max(4),
    confidence: z.coerce.number().int().min(1).max(3).nullable().optional(),
    responseMs: z.coerce.number().int().min(0).max(3_600_000).nullable().optional(),
  }),
}), asyncHandler(c.review));

export default router;
