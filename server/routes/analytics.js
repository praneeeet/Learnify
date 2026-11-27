import { Router } from 'express';
import { z } from 'zod';
import { asyncHandler } from '../middleware/errors.js';
import { validate } from '../middleware/validate.js';
import { analytics } from '../controllers/analyticsController.js';

const analyticsQuery = z.object({ days: z.coerce.number().int().min(7).max(365).default(30) });

const router = Router();
router.get('/', validate({ query: analyticsQuery }), asyncHandler(analytics));

export default router;
