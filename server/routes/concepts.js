import { Router } from 'express';
import { z } from 'zod';
import { asyncHandler } from '../middleware/errors.js';
import { validate } from '../middleware/validate.js';
import * as c from '../controllers/conceptsController.js';

const router = Router();
const id = z.coerce.number().int().positive();
const optId = z.preprocess(v => (v === '' ? undefined : v), id.nullable().optional());
const params = z.object({ id });
const coord = z.coerce.number().int().min(-100000).max(100000).nullable().optional();
const label = z.string().trim().min(1).max(150);
const description = z.string().trim().max(2000).nullable().optional();

router.get('/', validate({ query: z.object({ subjectId: optId }) }), asyncHandler(c.list));
router.get('/graph', validate({ query: z.object({ subjectId: optId }) }), asyncHandler(c.graph));
router.delete('/prerequisites/:edgeId', validate({ params: z.object({ edgeId: id }) }), asyncHandler(c.removePrerequisite));

router.post('/', validate({ body: z.object({ label, subjectId: optId, description }) }), asyncHandler(c.create));
router.get('/:id', validate({ params }), asyncHandler(c.get));
router.patch('/:id', validate({
  params,
  body: z.object({ label: label.optional(), description, subjectId: optId, x: coord, y: coord }),
}), asyncHandler(c.update));
router.delete('/:id', validate({ params }), asyncHandler(c.remove));
router.post('/:id/prerequisites', validate({ params, body: z.object({ prereqId: id }) }), asyncHandler(c.addPrerequisite));

export default router;
