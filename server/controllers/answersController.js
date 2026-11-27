import { badRequest } from '../middleware/errors.js';
import { assertOwned } from '../services/masteryService.js';
import { gradeAnswer, listSubmissions } from '../services/gradingService.js';

export async function grade(req, res) {
  const { answerText, conceptId, paperQuestionId } = req.body;
  await assertOwned('concepts', conceptId, req.userId);
  const pq = await assertOwned('paper_questions', paperQuestionId, req.userId);
  const question = req.body.question || pq?.text;
  const marks = req.body.marks ?? (pq?.marks > 0 ? pq.marks : 10);
  if (!question) throw badRequest('Enter the question you answered.');
  if (!answerText && !req.file) throw badRequest('Write an answer or attach a photo of it.');
  const out = await gradeAnswer({ userId: req.userId, question, marks, answerText, file: req.file, conceptId, paperQuestionId });
  res.json(out);
}

export async function list(req, res) {
  res.json({ submissions: await listSubmissions(req.userId) });
}
