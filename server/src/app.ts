import compression from 'compression';
import express, { type Express } from 'express';
import helmet from 'helmet';
import rateLimitMiddleware from 'express-rate-limit';
import { isIP } from 'node:net';
import { requireAuth } from './auth/auth';
import { loadUploadsConfig, type Config, type UploadsConfig } from './config';
import type { Db } from './db/db';
import { errorHandler, notFound } from './http/errors';
import { siteRouter } from './http/site';
import { buildVersion } from './services/version';
import type { FetchLike } from './services/integrations';
import { fetchIntegration } from './services/integration-http';
import { noRealtime, type Realtime } from './realtime/hub';
import { messagePushHook } from './services/chat-jobs';
import type { PushSender } from './services/push';
import type { ChatPushMessage } from '@offix/core';
import { createMediaStore, type MediaStore } from './services/media';
import { chatsRouter } from './routes/chats';
import { filesPublicRouter, filesRouter } from './routes/files';
import { messagesRouter } from './routes/messages';
import { authRouter } from './routes/auth';
import { discussionsRouter } from './routes/discussions';
import { goalsRouter } from './routes/goals';
import { integrationsRouter } from './routes/integrations';
import { minutesRouter } from './routes/minutes';
import { localEngine, type MinutesEngine } from './services/minutes';
import { meetingsRouter } from './routes/meetings';
import { metricsRouter } from './routes/metrics';
import { reportRouter } from './routes/report';
import { notificationsRouter } from './routes/notifications';
import { notesRouter } from './routes/notes';
import { orgRouter } from './routes/org';
import { pushRouter } from './routes/push';
import { roadmapRouter } from './routes/roadmap';
import { tasksRouter } from './routes/tasks';
import { functionsRouter } from './routes/functions';
import { companyRouter } from './routes/company';
import { requireModule } from './services/modules';
import { isSandboxLogin, SANDBOX_COMPANY, sandboxGuard, sandboxInfo } from './seed/sandbox';
import { templatesRouter } from './routes/templates';
import { usersRouter } from './routes/users';
import { securityRouter } from './routes/security';
import { accountRouter } from './routes/account';
import { contactsRouter } from './routes/contacts';
import { myNotesRouter } from './routes/my-notes';
import { qrPublicRouter } from './routes/qr';
import { knowledgeRouter } from './routes/knowledge';
import { salesRouter } from './routes/sales';
import { createKnowledgeService, type KnowledgeService } from './services/knowledge';
import { aiProviderFromEnv } from './services/ai';

export interface AppOptions {
  db: Db;
  config: Pick<Config, 'jwtSecret' | 'corsOrigins'> & { mail?: Pick<Config['mail'], 'enabled'>; uploads?: UploadsConfig; webDist?: string | null; sandbox?: boolean; registrationEnabled?: boolean };
  now?: () => Date;
  rateLimit?: boolean;
  /** Запросы интеграций в 1С и Moodle; в тестах и демо — поддельные системы. */
  integrationFetch?: FetchLike;
  /** События в реальном времени; без сокета — молчат. */
  realtime?: Realtime;
  /** Push о сообщениях в чатах; не задан — не шлём. */
  messagePush?: PushSender<ChatPushMessage>;
  /** Хранилище файлов; не задано — создаётся по config.uploads (или UPLOADS_DIR). */
  media?: MediaStore;
  /** База знаний с ИИ; не задана — нейросеть по окружению (KNOWLEDGE_AI), иначе встроенный поиск. */
  knowledge?: KnowledgeService;
  minutes?: { engine?: MinutesEngine; wake?: () => Promise<void> };
}

export function createApp({ db, config, now = () => new Date(), rateLimit, integrationFetch = fetchIntegration, realtime = noRealtime, messagePush, media, knowledge, minutes }: AppOptions): Express {
  const store = media ?? createMediaStore(config.uploads ?? loadUploadsConfig(), config.jwtSecret);
  const kb = knowledge ?? createKnowledgeService(db, store, { provider: aiProviderFromEnv(), now });
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 'loopback');
  // API отдаёт JSON и файлы: страниц нет, исполнять нечего. Файлы и превью
  // ставят свой заголовок (sandbox) и разрешают встраивание с сайта и из приложения.
  app.use(
    helmet({
      contentSecurityPolicy: { useDefaults: false, directives: { defaultSrc: ["'none'"], frameAncestors: ["'none'"], imgSrc: ["'self'", 'data:', 'blob:'], mediaSrc: ["'self'", 'blob:'] } },
      crossOriginResourcePolicy: { policy: 'same-site' },
    }),
  );
  app.use(compression());
  const limited = (limit: number, windowMs = 60_000) => rateLimitMiddleware({
    limit, windowMs, standardHeaders: 'draft-8', legacyHeaders: false,
    skip: () => rateLimit === false,
    handler: (_req, res) => res.status(429).json({ error: { code: 'RATE_LIMITED', message: 'Слишком много запросов. Попробуйте позже' } }),
  });
  app.use('/api/v1', limited(600));
  const writes = limited(120);
  app.use('/api/v1', (req, res, next) => {
    if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) writes(req, res, next);
    else next();
  });
  app.use(express.json({ limit: '200kb' }));
  app.use((req, res, next) => {
    const origin = req.headers.origin;
    if (origin && config.corsOrigins.includes(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type, Idempotency-Key');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, PUT, DELETE, OPTIONS');
    }
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  // Проверка для прокси, службы и скриптов обновления: база, версия сборки, последняя миграция.
  // База не отвечает — 503, чтобы прокси и update-скрипт видели сбой, а не «живой» сервер.
  const version = buildVersion();
  const registrationEnabled = !config.sandbox && config.registrationEnabled !== false;
  const health: express.RequestHandler = async (req, res) => {
    let migration: string | null = null;
    let database: 'ok' | 'error' = 'ok';
    try {
      migration = (await db.query<{ name: string }>('SELECT name FROM schema_migrations ORDER BY name DESC LIMIT 1')).rows[0]?.name ?? null;
    } catch {
      database = 'error';
    }
    const ok = database === 'ok';
    res.setHeader('Cache-Control', 'no-store');
    const ip = req.socket.remoteAddress?.replace(/^::ffff:/, '') ?? '';
    const local = !req.get('X-Forwarded-For') && (ip === '::1' || (isIP(ip) === 4 && ip.startsWith('127.')));
    if (!local) {
      res.status(ok ? 200 : 503).json({ ok });
      return;
    }
    // Без ffmpeg у видео нет обложки, а голосовые из браузера не перекодируются.
    res.status(ok ? 200 : 503).json({
      ok,
      status: ok ? 'ok' : 'error',
      database,
      version,
      migration,
      site: !!config.webDist,
      media: { ffmpeg: await store.hasFfmpeg(), max_upload_bytes: store.maxBytes },
    });
  };
  app.get('/api/health', health);
  app.get('/health', health);

  const v1 = express.Router();
  // Вход по QR опрашивается часто — свой лимит, до общего лимита /auth.
  v1.use('/auth/qr', qrPublicRouter(db, config.jwtSecret, now, { rateLimit }));
  // Песочница: список готовых входов для страницы входа. Без OFFIX_SANDBOX — пусто.
  v1.get('/auth/sandbox', async (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const info = config.sandbox ? await sandboxInfo(db) : { enabled: false, company_name: null, people: [] };
    res.json({ data: { ...info, registration_enabled: registrationEnabled } });
  });
  // Общие демовходы ограничены по IP, остальные дополнительно блокируются на уровне учётной записи.
  v1.use('/auth', authRouter(db, config.jwtSecret, {
    rateLimit, lockoutExempt: config.sandbox ? isSandboxLogin : undefined,
    registrationEnabled, demoCompany: config.sandbox ? SANDBOX_COMPANY : undefined, now,
  }));
  // Файлы по подписанной ссылке и превью — без заголовка Authorization (<img>, <video>).
  v1.use('/files', filesPublicRouter(db, store, now, rateLimit !== false));
  v1.use(requireAuth(db, config.jwtSecret));
  if (config.sandbox) v1.use(sandboxGuard(db));
  const mediaCtx = { store, now };
  v1.use('/files', filesRouter(db, mediaCtx, realtime, rateLimit !== false));
  v1.use('/users', usersRouter(db, realtime, store, now, rateLimit !== false));
  v1.use('/security', securityRouter(db, now));
  v1.use('/company', companyRouter(db, realtime));
  v1.use('/functions', functionsRouter(db, realtime));
  v1.use('/account', accountRouter(db, config.jwtSecret, now, realtime));
  v1.use('/contacts', contactsRouter(db, realtime));
  v1.use('/org', orgRouter(db));
  v1.use('/goals', goalsRouter(db, now));
  v1.use('/tasks', tasksRouter(db, now, mediaCtx, realtime));
  v1.use('/notifications', notificationsRouter(db));
  v1.use('/metrics', metricsRouter(db, now));
  v1.use('/meetings', meetingsRouter(db, now));
  if (!config.sandbox) v1.use('/meetings', minutesRouter(db, minutes?.engine ?? localEngine(kb.provider), minutes?.wake));
  v1.use('/report', reportRouter(db, now, { mailAvailable: !!config.mail?.enabled }));
  v1.use('/push', pushRouter(db));
  v1.use('/templates', templatesRouter(db, now));
  v1.use('/discussions', discussionsRouter(db, mediaCtx));
  v1.use('/notes', notesRouter(db));
  v1.use('/knowledge', requireModule(db, 'knowledge_ai'), knowledgeRouter(db, mediaCtx, kb, { rateLimit }));
  v1.post(['/integrations/test', '/integrations/:id/sync'], limited(6));
  v1.post('/chats/:id/messages', limited(40));
  v1.use('/integrations', requireModule(db, 'integrations'), integrationsRouter(db, now, integrationFetch));
  v1.use('/sales', requireModule(db, 'sales'), salesRouter(db, mediaCtx, rateLimit !== false));
  const chatDeps = { db, now, rt: realtime, media: mediaCtx, onMessage: messagePush ? messagePushHook(db, messagePush, realtime, now) : undefined };
  v1.use('/chats', requireModule(db, 'chats'), chatsRouter(chatDeps));
  v1.use('/messages', requireModule(db, 'chats'), messagesRouter(chatDeps));
  v1.use('/my-notes', requireModule(db, 'my_notes'), myNotesRouter(chatDeps));
  v1.use('/', roadmapRouter(db, now));
  app.use('/api/v1', v1);
  app.use('/api', (_req, _res, next) => next(notFound('Метод не найден')));
  if (config.webDist) app.use(siteRouter(config.webDist));
  app.use(errorHandler);
  return app;
}
