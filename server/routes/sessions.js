import { Router } from 'express';
import { asyncHandler } from '../middleware/errors.js';
import { validate } from '../middleware/validate.js';
import * as c from '../controllers/sessionsController.js';

const router = Router();

router.post('/', validate({ body: c.createSchema }), asyncHandler(c.create));
router.get('/', validate({ query: c.listQuery }), asyncHandler(c.list));

export default router;
