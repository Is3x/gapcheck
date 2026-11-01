// POST /api/react {id, kind} -> 201. kind is one of surprised | expected | doubt.
import { handle, readJson, knownQuestion, rateLimit, db, today, json, HttpError, REACTIONS } from '../../lib/api.mjs';

export const onRequest = handle(['POST'], async ({ request, env }) => {
  await rateLimit(request);
  const body = await readJson(request);
  await knownQuestion(env, request.url, body.id);
  if (!REACTIONS.includes(body.kind)) throw new HttpError(400, 'kind must be one of ' + REACTIONS.join(', '));
  await db(() => env.DB.prepare('INSERT INTO reactions (question_id, kind, day) VALUES (?, ?, ?)').bind(body.id, body.kind, today()).run());
  return json(201, { ok: true });
});
