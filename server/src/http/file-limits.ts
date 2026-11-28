import type { Options } from 'express-rate-limit';
import { actorOf } from '../auth/auth';

export function fileLimitOptions(limit: number, enabled: boolean, authenticated: boolean): Partial<Options> {
  return {
    windowMs: 60_000,
    limit,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    skip: () => !enabled,
    ...(authenticated ? { keyGenerator: actorOfId } : {}),
    handler: (_req, res) => res.status(429).json({ error: { code: 'RATE_LIMITED', message: 'Слишком много запросов к файлам. Подождите минуту' } }),
  };
}

function actorOfId(req: Parameters<typeof actorOf>[0]): string {
  return actorOf(req).id;
}
