import { getForecast } from '../services/forecastService.js';

export async function forecast(req, res) {
  res.json(await getForecast(req.userId, req.valid.query.examId ?? null));
}
