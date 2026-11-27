import { Router } from 'express';
import { asyncHandler } from '../middleware/errors.js';
import { validate } from '../middleware/validate.js';
import * as c from '../controllers/authController.js';

const router = Router();

router.post('/register', validate({ body: c.registerSchema }), asyncHandler(c.register));
router.post('/login', validate({ body: c.loginSchema }), asyncHandler(c.login));
router.post('/demo', asyncHandler(c.demo));

export default router;
