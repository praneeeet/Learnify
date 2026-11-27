import { Router } from 'express';
import { asyncHandler } from '../middleware/errors.js';
import { validate } from '../middleware/validate.js';
import * as c from '../controllers/tasksController.js';

const router = Router();

router.get('/', validate({ query: c.listQuery }), asyncHandler(c.list));
router.post('/', validate({ body: c.createSchema }), asyncHandler(c.create));
router.patch('/:id', validate({ params: c.idParam, body: c.updateSchema }), asyncHandler(c.update));
router.delete('/:id', validate({ params: c.idParam }), asyncHandler(c.remove));

export default router;
