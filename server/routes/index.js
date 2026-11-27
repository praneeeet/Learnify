// Mounts every area router. Each area owns its own file in this folder.
import { Router } from 'express';
import { requireAuth } from '../middleware/auth.js';
import { apiLimiter, authLimiter } from '../middleware/rateLimit.js';

import auth from './auth.js';
import me from './me.js';
import subjects from './subjects.js';
import exams from './exams.js';
import tasks from './tasks.js';
import sessions from './sessions.js';
import notifications from './notifications.js';

import materials from './materials.js';
import reader from './reader.js';
import notes from './notes.js';
import chat from './chat.js';
import search from './search.js';
import resources from './resources.js';

import flashcards from './flashcards.js';
import quiz from './quiz.js';
import practice from './practice.js';
import mockExams from './mockExams.js';
import gaps from './gaps.js';
import misconceptions from './misconceptions.js';
import concepts from './concepts.js';
import pastPapers from './pastPapers.js';
import answers from './answers.js';

import dashboard from './dashboard.js';
import planner from './planner.js';
import forecast from './forecast.js';
import analytics from './analytics.js';

const router = Router();

// Public
router.use('/auth', authLimiter, auth);

// Everything below requires a signed-in user
router.use(requireAuth, apiLimiter);
router.use('/me', me);
router.use('/subjects', subjects);
router.use('/exams', exams);
router.use('/tasks', tasks);
router.use('/sessions', sessions);
router.use('/notifications', notifications);

router.use('/materials', materials);
router.use('/reader', reader);
router.use('/notes', notes);
router.use('/chat', chat);
router.use('/search', search);
router.use('/resources', resources);

router.use('/flashcards', flashcards);
router.use('/quiz', quiz);
router.use('/practice', practice);
router.use('/mock-exams', mockExams);
router.use('/gaps', gaps);
router.use('/misconceptions', misconceptions);
router.use('/concepts', concepts);
router.use('/past-papers', pastPapers);
router.use('/answers', answers);

router.use('/dashboard', dashboard);
router.use('/planner', planner);
router.use('/forecast', forecast);
router.use('/analytics', analytics);

export default router;
