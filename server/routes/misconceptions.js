import { Router } from 'express';
import { z } from 'zod';
import { asyncHandler } from '../middleware/errors.js';
import { validate } from '../middleware/validate.js';
import * as c from '../controllers/misconceptionsController.js';

const router = Router();
const id = z.coerce.number().int().positive();

router.get('/', validate({
  query: z.object({
    resolved: z.enum(['0', '1', 'true', 'false']).optional().transform(v => (v === undefined ? undefined : v === '1' || v === 'true')),
    conceptId: z.preprocess(v => (v === '' ? undefined : v), id.optional()),
  }),
}), asyncHandler(c.list));

router.patch('/:id', validate({ params: z.object({ id }), body: z.object({ resolved: z.boolean() }) }), asyncHandler(c.update));

export default router;
