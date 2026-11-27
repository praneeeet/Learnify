import { Router } from 'express';
import { z } from 'zod';
import { asyncHandler } from '../middleware/errors.js';
import { validate } from '../middleware/validate.js';
import * as c from '../controllers/mockExamsController.js';

const router = Router();
const id = z.coerce.number().int().positive();
const optId = z.preprocess(v => (v === '' ? undefined : v), id.nullable().optional());
const params = z.object({ id });

router.get('/', asyncHandler(c.list));

router.post('/', validate({
  body: z.object({
    examId: optId, subjectId: optId,
    count: z.coerce.number().int().min(5).max(50).default(10),
    minutes: z.coerce.number().int().min(5).max(180).optional(),
  }),
}), asyncHandler(c.create));

router.get('/:id', validate({ params }), asyncHandler(c.get));

router.post('/:id/submit', validate({
  params,
  body: z.object({
    answers: z.array(z.object({
      questionId: id,
      selectedIndex: z.coerce.number().int().min(0).max(9),
      confidence: z.coerce.number().int().min(1).max(3).nullable().optional(),
    })).max(100),
  }),
}), asyncHandler(c.submit));

export default router;
