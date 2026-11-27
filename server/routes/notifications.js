import { Router } from 'express';
import { asyncHandler } from '../middleware/errors.js';
import { validate } from '../middleware/validate.js';
import * as c from '../controllers/notificationsController.js';

const router = Router();

router.get('/', asyncHandler(c.list));
router.post('/read-all', asyncHandler(c.readAll));
router.post('/:id/read', validate({ params: c.idParam }), asyncHandler(c.read));

export default router;
