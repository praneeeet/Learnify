import * as gaps from '../services/gapService.js';
import { listMisconceptions } from '../services/misconceptionService.js';
import { questionOut } from '../services/quizService.js';

export async function list(req, res) {
  const list = await gaps.scan(req.userId);
  const [readiness, misconceptions, retentionRisks] = await Promise.all([
    gaps.readiness(req.userId, list),
    listMisconceptions(req.userId),
    gaps.retentionRisks(req.userId),
  ]);
  res.json({ readiness, gaps: list, misconceptions, retentionRisks });
}

export async function scan(req, res) {
  res.json({ gaps: await gaps.scan(req.userId) });
}

export async function trace(req, res) {
  res.json(await gaps.trace(req.userId, req.valid.params.id, req.body.tested));
}

export async function healQuestion(req, res) {
  const q = await gaps.healQuestion(req.userId, req.valid.params.id);
  res.json({ question: questionOut(q) });
}

export async function plan(req, res) {
  res.json({ tasks: await gaps.plan(req.userId, req.valid.params.id) });
}
