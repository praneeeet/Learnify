import { getAnalytics } from '../services/analyticsService.js';

export async function analytics(req, res) {
  res.json(await getAnalytics(req.userId, req.valid.query.days));
}
