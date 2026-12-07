import { createHash, randomBytes } from 'node:crypto';
import type { Queryable } from '../db/db';

export const NO_PASSWORD = '!';
export const setupDigest = (token: string) => createHash('sha256').update(token).digest('hex');

export async function issuePasswordSetup(q: Queryable, id: string, now: Date): Promise<string> {
  const token = randomBytes(32).toString('base64url');
  const expires = new Date(now.getTime() + 24 * 60 * 60_000).toISOString();
  await q.query('UPDATE users SET password_setup_hash = $2, password_setup_expires_at = $3 WHERE id = $1', [id, setupDigest(token), expires]);
  // Фрагмент остаётся в браузере и не попадает в URL HTTP-запроса.
  return '/login/setup#' + token;
}

