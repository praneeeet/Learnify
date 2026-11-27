import { Router } from 'express';
import { z } from 'zod';
import { asyncHandler } from '../middleware/errors.js';
import { validate } from '../middleware/validate.js';
import { forecast } from '../controllers/forecastController.js';

const forecastQuery = z.object({ examId: z.coerce.number().int().positive().optional() });

const router = Router();
router.get('/', validate({ query: forecastQuery }), asyncHandler(forecast));

export default router;
