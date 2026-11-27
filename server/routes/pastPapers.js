import { Router } from 'express';
import fs from 'fs/promises';
import { z } from 'zod';
import { asyncHandler } from '../middleware/errors.js';
import { validate } from '../middleware/validate.js';
import { aiLimiter } from '../middleware/rateLimit.js';
import { uploadDocument } from '../middleware/upload.js';
import * as c from '../controllers/pastPapersController.js';

const router = Router();
const id = z.coerce.number().int().positive();
const blank = v => (v === '' ? undefined : v);
const optId = z.preprocess(blank, id.nullable().optional());

router.get('/', asyncHandler(c.list));
router.get('/topic-weights', validate({ query: z.object({ subjectId: optId, examId: optId }) }), asyncHandler(c.topicWeights));

// multipart `file` (+ fields) or JSON { title, year?, subjectId?, text }. Text papers are processed right away (AI).
router.post('/', aiLimiter, uploadDocument.single('file'), validate({
  body: z.object({
    title: z.preprocess(blank, z.string().trim().min(1).max(255).optional()),
    year: z.preprocess(blank, z.coerce.number().int().min(1900).max(2100).nullable().optional()),
    subjectId: optId,
    examId: optId,
    text: z.preprocess(blank, z.string().trim().min(10, 'The pasted text is too short').max(200000).optional()),
  }),
}), asyncHandler(c.create));

router.get('/:id', validate({ params: z.object({ id }) }), asyncHandler(c.get));
router.delete('/:id', validate({ params: z.object({ id }) }), asyncHandler(c.remove));

// Remove an uploaded file when the request fails before it was stored as a material.
// eslint-disable-next-line no-unused-vars
router.use((err, req, res, next) => {
  if (req.file?.path) fs.unlink(req.file.path).catch(() => {});
  next(err);
});

export default router;
