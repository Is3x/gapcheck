// POST /api/request {text} -> 201. A viral take Ask Gapcheck couldn't answer, sent only when the person taps
// "Request this". Stores the text and the day, nothing else.
import { handle, readJson, rateLimit, db, today, json, HttpError } from '../../lib/api.mjs';

export const onRequest = handle(['POST'], async ({ request, env }) => {
  await rateLimit(request);
  const body = await readJson(request);
  const text = typeof body.text === 'string' ? body.text.replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim() : '';
  if (!text || text.length > 280) throw new HttpError(400, 'text must be 1 to 280 characters');
  await db(() => env.DB.prepare('INSERT INTO requests (text, day) VALUES (?, ?)').bind(text, today()).run());
  return json(201, { ok: true });
});
