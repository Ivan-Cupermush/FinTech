import { Router, raw } from 'express';
import { actorOf } from '../auth/auth';
import type { Db } from '../db/db';
import { ApiError, badRequest, conflict, notFound } from '../http/errors';
import { idParam } from '../http/validate';
import { audit } from '../services/audit';
import { minutesWorker, openAudio, sealAudio, type MinutesEngine } from '../services/minutes';

const formats = new Set(['audio/webm', 'audio/ogg', 'audio/mp4', 'audio/mpeg', 'audio/wav', 'audio/x-wav', 'audio/x-m4a']);
const size = 96 * 1024 * 1024;

export function minutesRouter(db: Db, engine?: MinutesEngine, wake = engine && minutesWorker(db, engine)) {
  const r = Router();
  let uploading = false;
  r.use('/:id/minutes', async (req, res, next) => {
    res.set('Cache-Control', 'private, no-store');
    const actor = actorOf(req);
    const id = idParam(req.params.id).toLowerCase();
    const args = [id, actor.company_id, actor.id];
    const access = await db.query(
      `SELECT 1 FROM meetings m JOIN meeting_participants p ON p.meeting_id=m.id AND p.user_id=m.organizer_id
       WHERE m.id=$1 AND m.company_id=$2 AND m.organizer_id=$3`, args);
    if (!access.rows.length || actor.role === 'observer') throw notFound();
    res.locals.args = args;
    next();
  });

  const where = 'meeting_id=$1 AND company_id=$2 AND owner_id=$3 AND expires_at>now()';
  r.get('/:id/minutes', async (_req, res) => {
    const { rows } = await db.query(
      `SELECT id,state,transcript,drafts,confirmed_at,expires_at,audio_until,
        (audio IS NOT NULL AND audio_until>now()) AS has_audio FROM meeting_minutes WHERE ${where}`, res.locals.args);
    res.json({ data: { enabled: !!engine, minutes: rows[0] ?? null } });
  });

  r.get('/:id/minutes/audio', async (_req, res) => {
    if (!engine) throw conflict('Обработка записей отключена');
    const { rows: [row] } = await db.query<{ audio: Uint8Array; mime: string; meeting_id: string }>(
      `SELECT audio,mime,meeting_id FROM meeting_minutes WHERE ${where} AND audio_until>now() AND audio IS NOT NULL`, res.locals.args);
    if (!row || !formats.has(row.mime)) throw notFound();
    res.set('Content-Type', row.mime).send(openAudio(row.audio, engine.key, row.meeting_id));
  });

  r.post('/:id/minutes', async (req, res, next) => {
    if (!engine) throw conflict('Подключите локальные модели и ключ записи');
    if (req.query.confirmed !== 'yes') throw badRequest('Подтвердите уведомление участников и основание для записи');
    if (!formats.has(req.headers['content-type']?.split(';')[0]?.toLowerCase() ?? '')) throw badRequest('Нужен аудиофайл');
    if (uploading) throw new ApiError('RATE_LIMITED', 'Сервер принимает другую запись. Повторите через минуту');
    uploading = true;
    const release = () => { uploading = false; };
    res.once('close', release);
    next();
  }, raw({ type: () => true, limit: size, inflate: false }), async (req, res) => {
    if (!engine || !Buffer.isBuffer(req.body) || !req.body.length) throw badRequest('Пустая запись');
    const args: string[] = res.locals.args;
    const mime = req.headers['content-type']!.split(';')[0]!.toLowerCase();
    const audio = sealAudio(req.body, engine.key, args[0]!);
    await db.tx(async q => {
      await q.query('DELETE FROM meeting_minutes WHERE meeting_id=$1 AND expires_at<=now()', [args[0]]);
      const result = await q.query(
        `INSERT INTO meeting_minutes (meeting_id,company_id,owner_id,audio,mime,state)
         SELECT id,company_id,organizer_id,$4,$5,'queued' FROM meetings
         WHERE id=$1 AND company_id=$2 AND organizer_id=$3
         ON CONFLICT (meeting_id) DO NOTHING RETURNING id`, [...args, audio, mime]);
      if (!result.rows.length) throw conflict('Запись уже существует. Обновите страницу');
      await audit(q, { company_id: args[1]!, actor_id: args[2]!, entity_type: 'company', entity_id: args[1]!,
        event_type: 'meeting.recording_confirmed', new_values: { meeting_id: args[0], confirmed: true } });
    });
    res.status(202).json({ data: { state: 'queued' } });
    void wake?.().catch(() => console.error('minutes: queue unavailable'));
  });

  r.post('/:id/minutes/retry', async (_req, res) => {
    if (!engine) throw conflict('Обработка записей отключена');
    const result = await db.query(`UPDATE meeting_minutes SET state='queued', updated_at=now()
      WHERE ${where} AND state='failed' AND (transcript<>'' OR (audio IS NOT NULL AND audio_until>now())) RETURNING id`, res.locals.args);
    if (!result.rows.length) throw conflict('Повторная обработка недоступна');
    res.status(202).json({ data: { state: 'queued' } });
    void wake?.().catch(() => console.error('minutes: queue unavailable'));
  });

  r.delete('/:id/minutes', async (_req, res) => {
    await db.query(`DELETE FROM meeting_minutes WHERE ${where}`, res.locals.args);
    res.sendStatus(204);
  });
  return r;
}
