// POST /api/react {id, kind, previous} -> 200. Reactions toggle like a like button:
//   {kind: 'doubt'}                        add a reaction
//   {kind: 'doubt', previous: 'surprised'} switch (one 'surprised' removed, one 'doubt' added)
//   {kind: null, previous: 'surprised'}    undo
// kind/previous are one of surprised | expected | doubt (or null). Nothing identifies who reacted, so a removal
// takes away one matching reaction for that question and never goes below zero.
import { handle, readJson, knownQuestion, rateLimit, db, today, json, HttpError, REACTIONS } from '../../lib/api.mjs';

const valid = k => k === null || k === undefined || REACTIONS.includes(k);

export const onRequest = handle(['POST'], async ({ request, env }) => {
  await rateLimit(request);
  const body = await readJson(request);
  await knownQuestion(env, request.url, body.id);
  const kind = body.kind == null ? null : body.kind, previous = body.previous == null ? null : body.previous;
  if (!valid(kind) || !valid(previous)) throw new HttpError(400, 'kind and previous must be one of ' + REACTIONS.join(', ') + ', or null');
  if (kind === null && previous === null) throw new HttpError(400, 'nothing to change: give kind, previous, or both');
  if (kind === previous) throw new HttpError(400, 'kind and previous are the same');
  if (previous) {
    await db(() => env.DB.prepare('DELETE FROM reactions WHERE rowid = (SELECT rowid FROM reactions WHERE question_id = ? AND kind = ? LIMIT 1)').bind(body.id, previous).run());
  }
  if (kind) {
    await db(() => env.DB.prepare('INSERT INTO reactions (question_id, kind, day) VALUES (?, ?, ?)').bind(body.id, kind, today()).run());
  }
  return json(200, { ok: true });
});
