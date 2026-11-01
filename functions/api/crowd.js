// GET /api/crowd?id=... -> {id, n, avg, minForAverage, reactions}. avg stays null until MIN_CROWD guesses.
import { handle, knownQuestion, db, json, HttpError, MIN_CROWD, REACTIONS } from '../../lib/api.mjs';

export const onRequest = handle(['GET'], async ({ request, env }) => {
  const id = new URL(request.url).searchParams.get('id');
  if (!id) throw new HttpError(400, 'missing id');
  await knownQuestion(env, request.url, id);
  const g = await db(() => env.DB.prepare('SELECT COUNT(*) AS n, AVG(value) AS avg FROM guesses WHERE question_id = ?').bind(id).first());
  const r = await db(() => env.DB.prepare('SELECT kind, COUNT(*) AS n FROM reactions WHERE question_id = ? GROUP BY kind').bind(id).all());
  const reactions = Object.fromEntries(REACTIONS.map(k => [k, 0]));
  for (const row of r.results || []) reactions[row.kind] = row.n;
  const n = g ? g.n : 0;
  return json(200, { id, n, avg: n >= MIN_CROWD ? g.avg : null, minForAverage: MIN_CROWD, reactions }, { 'Cache-Control': 'public, max-age=30' });
});
