// GET /api/health -> 200 when the database answers, 503 otherwise.
import { handle, db, json } from '../../lib/api.mjs';

export const onRequest = handle(['GET'], async ({ env }) => {
  await db(() => env.DB.prepare('SELECT 1 AS ok').first());
  return json(200, { ok: true });
});
