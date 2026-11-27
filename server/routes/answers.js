import { Router } from 'express';
import fs from 'fs/promises';
import { z } from 'zod';
import { asyncHandler } from '../middleware/errors.js';
import { validate } from '../middleware/validate.js';
import { aiLimiter } from '../middleware/rateLimit.js';
import { uploadImage } from '../middleware/upload.js';
import * as c from '../controllers/answersController.js';

const router = Router();
const blank = v => (v === '' ? undefined : v);
const optId = z.preprocess(blank, z.coerce.number().int().positive().nullable().optional());

router.get('/', asyncHandler(c.list));

// multipart (question, marks, answerText?, image?, conceptId?, paperQuestionId?) or the same fields as JSON without image
router.post('/grade', aiLimiter, uploadImage.single('image'), validate({
  body: z.object({
    question: z.preprocess(blank, z.string().trim().min(3).max(4000).optional()),
    marks: z.preprocess(blank, z.coerce.number().int().min(1).max(100).optional()),
    answerText: z.preprocess(blank, z.string().trim().max(20000).optional()),
    conceptId: optId,
    paperQuestionId: optId,
  }),
}), asyncHandler(c.grade));

// A failed grading must not leave the uploaded photo behind.
// eslint-disable-next-line no-unused-vars
router.use((err, req, res, next) => {
  if (req.file?.path) fs.unlink(req.file.path).catch(() => {});
  next(err);
});

export default router;
