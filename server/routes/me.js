import { Router } from 'express';
import { asyncHandler } from '../middleware/errors.js';
import { validate } from '../middleware/validate.js';
import * as c from '../controllers/meController.js';

const router = Router();

router.get('/', asyncHandler(c.getMe));
router.patch('/', validate({ body: c.updateSchema }), asyncHandler(c.updateMe));
router.delete('/', validate({ body: c.deleteSchema }), asyncHandler(c.deleteMe));
router.post('/password', validate({ body: c.passwordChangeSchema }), asyncHandler(c.changePassword));
router.get('/xp', asyncHandler(c.getXp));
router.get('/export', asyncHandler(c.exportMe));

export default router;
