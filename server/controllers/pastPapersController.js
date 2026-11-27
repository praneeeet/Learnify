import { badRequest, notFound } from '../middleware/errors.js';
import { assertOwned } from '../services/masteryService.js';
import * as papers from '../services/pastPaperService.js';

export async function list(req, res) {
  res.json({ papers: await papers.listPapers(req.userId) });
}

export async function create(req, res) {
  const { title, year, subjectId, examId, text } = req.body;
  await assertOwned('subjects', subjectId, req.userId);
  await assertOwned('exams', examId, req.userId);
  if (req.file) {
    const paper = await papers.createFromUpload({ userId: req.userId, file: req.file, title, year, subjectId, examId });
    return res.status(201).json({ paper });
  }
  if (!text) throw badRequest('Attach the paper as a file or paste its text.');
  if (!title) throw badRequest('Give the paper a title.');
  const paper = await papers.createFromText({ userId: req.userId, title, year, subjectId, examId, text });
  res.status(201).json({ paper });
}

export async function get(req, res) {
  const out = await papers.getPaper(req.userId, req.valid.params.id);
  if (!out) throw notFound('Past paper');
  res.json(out);
}

export async function remove(req, res) {
  await papers.deletePaper(req.userId, req.valid.params.id);
  res.json({ ok: true });
}

export async function topicWeights(req, res) {
  const { subjectId, examId } = req.valid.query;
  await assertOwned('subjects', subjectId, req.userId);
  await assertOwned('exams', examId, req.userId);
  res.json(await papers.topicWeights(req.userId, { subjectId, examId }));
}
