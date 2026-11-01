// POST /api/guess {id, value} -> 201. Stores only (question id, value, day).
import { handle, readJson, knownQuestion, rateLimit, db, today, json, HttpError } from '../../lib/api.mjs';

export const onRequest = handle(['POST'], async ({ request, env }) => {
  await rateLimit(request);
  const body = await readJson(request);
  const range = await knownQuestion(env, request.url, body.id);
  const value = body.value;
  if (typeof value !== 'number' || !Number.isFinite(value) || value < range.min || value > range.max) {
    throw new HttpError(400, 'value must be a number between ' + range.min + ' and ' + range.max);
  }
  await db(() => env.DB.prepare('INSERT INTO guesses (question_id, value, day) VALUES (?, ?, ?)').bind(body.id, value, today()).run());
  return json(201, { ok: true });
});
