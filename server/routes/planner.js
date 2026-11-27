import { Router } from 'express';
import { z } from 'zod';
import { asyncHandler } from '../middleware/errors.js';
import { validate } from '../middleware/validate.js';
import { diffDays, isValidIsoDate } from '../services/taskDto.js';
import { exportIcs, generate, getPlanner, priorities, rebalancePlan } from '../controllers/plannerController.js';

export const MAX_RANGE_DAYS = 62;
export const isoDateSchema = z.string().refine(isValidIsoDate, 'must be a date in YYYY-MM-DD format');
const idSchema = z.coerce.number().int().positive();

export const rangeQuery = z
  .object({ from: isoDateSchema.optional(), to: isoDateSchema.optional() })
  .refine(q => !q.from || !q.to || q.from <= q.to, { message: 'must be on or after from', path: ['to'] })
  .refine(q => !q.from || !q.to || diffDays(q.from, q.to) < MAX_RANGE_DAYS, { message: `range can cover at most ${MAX_RANGE_DAYS} days`, path: ['to'] });

const generateBody = z.object({
  examId: idSchema.nullable().optional(),
  from: isoDateSchema.nullable().optional(),
});

const prioritiesQuery = z.object({ examId: idSchema.optional() });

const router = Router();
router.get('/', validate({ query: rangeQuery }), asyncHandler(getPlanner));
router.post('/generate', validate({ body: generateBody }), asyncHandler(generate));
router.post('/rebalance', asyncHandler(rebalancePlan));
router.get('/priorities', validate({ query: prioritiesQuery }), asyncHandler(priorities));
router.get('/ics', validate({ query: rangeQuery }), asyncHandler(exportIcs));

export default router;
