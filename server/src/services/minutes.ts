import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import type { Db } from '../db/db';
import type { AiProvider } from './ai';
import { propose, transcribe } from './meeting-ai';

export interface MinutesEngine {
  key: Buffer;
  listen: (audio: Buffer) => Promise<string>;
  select: NonNullable<AiProvider['structured']>;
}

export function localEngine(ai: AiProvider): MinutesEngine | undefined {
  const { MEETING_PYTHON, MEETING_SCRIPT, MEETING_MODEL, MEETING_KEY } = process.env;
  if (!MEETING_PYTHON || !MEETING_SCRIPT || !MEETING_MODEL || !MEETING_KEY || !ai.structured) return;
  const key = Buffer.from(MEETING_KEY, 'base64');
  if (key.length !== 32) return;
  return { key, select: ai.structured, listen: audio => transcribe(audio, MEETING_PYTHON, MEETING_SCRIPT, MEETING_MODEL) };
}

export function sealAudio(data: Buffer, key: Buffer, meeting: string) {
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', key, iv);
  c.setAAD(Buffer.from(meeting));
  const body = Buffer.concat([c.update(data), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), body]);
}
export function openAudio(data: Uint8Array, key: Buffer, meeting: string) {
  const d = createDecipheriv('aes-256-gcm', key, data.subarray(0, 12));
  d.setAAD(Buffer.from(meeting));
  d.setAuthTag(data.subarray(12, 28));
  return Buffer.concat([d.update(data.subarray(28)), d.final()]);
}

export async function expireMinutes(db: Db) {
  await db.query('DELETE FROM meeting_minutes WHERE expires_at <= now()');
  await db.query('UPDATE meeting_minutes SET audio = NULL WHERE audio_until <= now() AND audio IS NOT NULL');
  await db.query(`UPDATE meeting_minutes SET state='failed'
    WHERE state IN ('transcribing','analyzing') AND updated_at < now() - interval '130 minutes'`);
}

/** Очередь в PostgreSQL. В установке с одним API одновременно обрабатывается одна встреча. */
export function minutesWorker(db: Db, engine: MinutesEngine) {
  let running: Promise<void> | undefined;
  let again = false;
  async function drain() {
    do {
      again = false;
      const { rows: [job] } = await db.query<{ id: string; meeting_id: string; transcript: string; audio: Uint8Array | null }>(
        `UPDATE meeting_minutes SET state='transcribing', updated_at=now()
         WHERE id=(SELECT id FROM meeting_minutes WHERE state='queued' AND expires_at>now()
           AND (audio_until>now() OR transcript<>'') ORDER BY confirmed_at LIMIT 1 FOR UPDATE SKIP LOCKED)
         RETURNING id, meeting_id, transcript, CASE WHEN transcript='' THEN audio END AS audio`);
      if (!job) continue;
      again = true;
      try {
        const transcript = job.transcript || await engine.listen(openAudio(job.audio!, engine.key, job.meeting_id));
        if (!transcript.trim()) throw new Error('Empty transcript');
        job.audio = null;
        await db.query(`UPDATE meeting_minutes SET transcript=$2, state='analyzing', updated_at=now()
          WHERE id=$1 AND state='transcribing'`, [job.id, transcript]);
        const drafts = await propose(transcript, engine.select, async () => {
          const result = await db.query(`UPDATE meeting_minutes SET updated_at=now()
            WHERE id=$1 AND state='analyzing' AND expires_at>now() RETURNING id`, [job.id]);
          if (!result.rows.length) throw new Error('Cancelled');
        });
        await db.query(`UPDATE meeting_minutes SET drafts=$2::jsonb, state='ready', updated_at=now()
          WHERE id=$1 AND state='analyzing'`, [job.id, JSON.stringify(drafts)]);
      } catch {
        await db.query(`UPDATE meeting_minutes SET state='failed', updated_at=now() WHERE id=$1`, [job.id]);
      }
    } while (again);
  }
  return () => {
    again = true;
    return running ??= drain().finally(() => { running = undefined; });
  };
}
