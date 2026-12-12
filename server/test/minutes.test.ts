import { randomBytes } from 'node:crypto';
import request from 'supertest';
import { expect, it } from 'vitest';
import { createApp } from '../src/app';
import { aiProviderFromEnv } from '../src/services/ai';
import { propose } from '../src/services/meeting-ai';
import { expireMinutes, minutesWorker, type MinutesEngine } from '../src/services/minutes';
import { documentAnswer } from '../src/services/document-answer';
import { NOW, SECRET, setup, validGoal } from './helpers';

it('не отправляет расшифровку во внешнюю Ollama и передаёт схему локальной модели', async () => {
  const env = { KNOWLEDGE_AI: 'ollama', MEETING_KEY: 'test', OLLAMA_CHAT_MODEL: 'qwen3:8b' };
  expect(() => aiProviderFromEnv({ ...env, OLLAMA_URL: 'https://external.example' })).toThrow(/loopback/);
  const local = aiProviderFromEnv(env, async (url, init) => {
    expect(url).toBe('http://localhost:11434/api/generate');
    expect(JSON.parse(init.body!)).toMatchObject({ format: { type: 'object' }, think: false, stream: false });
    return { ok: true, status: 200, json: async () => ({ response: '{"ids":[1]}' }) };
  });
  expect(await local.structured!('Вопрос', { type: 'object' })).toEqual({ ids: [1] });
});

it('выдаёт только исходные цитаты, отбрасывает придуманные номера', async () => {
  const chunks = [{ kind: 'doc' as const, id: 'one', title: 'Отчётность', goal_title: null, score: 0.9, content: 'Срок сдачи — три дня.' }];
  const a = await documentAnswer('Срок сдачи?', chunks, async () => ({ ids: [1, 1], text: 'Неделя' }));
  expect(a?.content).toBe('Срок сдачи — три дня. [1]');
  expect(a?.sources[0]?.id).toBe('one');
  expect(await documentAnswer('Срок?', chunks, async () => ({ ids: [5] }))).toBeNull();
  expect(await documentAnswer('Цена?', chunks, async () => ({ ids: [] }))).toBeNull();
});

it('сверяет поручения с репликами и не теряет конец длинной встречи', async () => {
  const line = '[65:00] Ольга, пришли отчёт к пятнице.';
  const tasks = await propose(('Справка. '.repeat(700)) + '\n' + line, async prompt => {
    const rows = JSON.parse(prompt.split('\n').at(-1)!) as [number, string][];
    const id = rows.find(([, text]) => text === line)?.[0];
    const draft = { line: id ?? 9000, title: 'Прислать отчёт', assignee: 'Ольга', deadline: 'вчера' };
    return { tasks: [draft, draft] };
  }, async () => {});
  expect(tasks).toHaveLength(1);
  expect(tasks[0]).toMatchObject({ assignee: 'Ольга', evidence: line, deadline: '' });
});

it('шифрует запись, ограничивает доступ, создаёт задачу один раз и очищает материалы', async () => {
  const ctx = await setup();
  const { db, demo } = ctx;
  const engine: MinutesEngine = {
    key: randomBytes(32),
    listen: async b => b.toString(),
    select: async () => ({ tasks: [{ line: 1, title: 'Подготовить отчёт', assignee: '', deadline: '' }] }),
  };
  const wake = minutesWorker(db, engine);
  const app = createApp({ db, knowledge: ctx.knowledge, media: ctx.store, minutes: { engine, wake },
    config: { jwtSecret: SECRET, corsOrigins: [] }, now: () => NOW, rateLimit: false });
  const actor = await ctx.as('olga');
  const owner = 'Bearer ' + await ctx.token('olga');
  const guest = 'Bearer ' + await ctx.token('anna');
  const meeting = await actor.post('/api/v1/meetings', {
    title: 'План', starts_at: '2026-11-02T10:00:00Z', ends_at: '2026-11-02T11:00:00Z',
    participant_ids: [demo.users.anna],
  });
  const path = '/api/v1/meetings/' + meeting.body.data.id + '/minutes';
  const audio = Buffer.from('[00:01] Подготовить отчёт.');
  const send = (token: string, suffix = '?confirmed=yes') =>
    request(app).post(path + suffix).set('Authorization', token).type('audio/webm').send(audio);
  expect((await send(guest)).status).toBe(404);
  expect((await send(owner, '')).status).toBe(400);
  expect((await send(owner)).status).toBe(202);
  await wake();
  expect((await send(owner)).status).toBe(409);
  expect((await request(app).get(path).set('Authorization', guest)).status).toBe(404);
  expect((await request(app).get(path + '/audio').set('Authorization', guest)).status).toBe(404);
  expect((await request(app).get(path + '/audio').set('Authorization', owner)).status).toBe(200);
  const record = (await request(app).get(path).set('Authorization', owner)).body.data.minutes;
  expect(record.state).toBe('ready');
  expect(record.transcript).toBe(audio.toString());
  const stored = await db.query<{ audio: Uint8Array }>('SELECT audio FROM meeting_minutes WHERE id=$1', [record.id]);
  expect(Buffer.from(stored.rows[0]!.audio).includes(audio)).toBe(false);
  const goal = await actor.post('/api/v1/goals', validGoal(demo.users.olga));
  expect(goal.status).toBe(201);
  const body = { title: 'Уточнённый отчёт', goal_id: goal.body.data.id, meeting_draft: { minutes_id: record.id, id: record.drafts[0].id } };
  const task = await actor.post('/api/v1/tasks', body);
  expect(task.status).toBe(201);
  expect((await actor.post('/api/v1/tasks', body)).status).toBe(409);
  await db.query("UPDATE meeting_minutes SET expires_at=now(), audio_until=now() WHERE id=$1", [record.id]);
  expect((await request(app).get(path + '/audio').set('Authorization', owner)).status).toBe(404);
  await expireMinutes(db);
  expect((await db.query('SELECT id FROM meeting_minutes WHERE id=$1', [record.id])).rows).toHaveLength(0);
  expect((await actor.get('/api/v1/tasks/' + task.body.data.id)).status).toBe(200);
  await db.close();
}, 60_000);

it('в профиле CPU задаёт четыре потока и не выгружает слои на GPU', async () => {
  const calls: string[] = [];
  const local = aiProviderFromEnv({ KNOWLEDGE_AI: 'ollama', OLLAMA_CPU_ONLY: '1' }, async (url, init) => {
    calls.push(new URL(url).pathname);
    expect(JSON.parse(init.body!).options).toMatchObject({ num_gpu: 0, num_thread: 4 });
    return { ok: true, status: 200, json: async () => ({ embeddings: [[0.5]], response: '{"tasks":[]}' }) };
  });
  await local.embed(['регламент']);
  await local.structured!('совещание', { type: 'object' });
  await local.generate!('вопрос');
  expect(calls).toEqual(['/api/embed', '/api/generate', '/api/generate']);
});

it('повторно разбирает только сбойный фрагмент, сверяя номера для каждой половины', async () => {
  const partIds: number[][] = [];
  let checks = 0;
  const drafts = await propose('Первая строка\nВторая строка\nТретья строка\nЧетвёртая строка', async prompt => {
    const ids = (JSON.parse(prompt.split('\n').at(-1)!) as [number, string][]).map(([id]) => id);
    partIds.push(ids);
    if (ids.length > 2) return { tasks: null };
    const task = { title: 'Пункт ' + ids[0], line: ids[0], assignee: '', deadline: '' };
    return { tasks: [task, { ...task, title: 'Из другой части', line: ids[0] === 1 ? 3 : 1 }] };
  }, async () => { checks++; });
  expect(partIds).toEqual([[1, 2, 3, 4], [1, 2], [3, 4]]);
  expect(checks).toBe(3);
  expect(drafts.map(draft => draft.evidence)).toEqual(['Первая строка', 'Третья строка']);
});

it('ограничивает повторы и учитывает отмену перед повторным разбором', async () => {
  let calls = 0;
  const fail = async () => { calls++; return {}; };
  await expect(propose('Раз\nДва', fail, async () => {})).rejects.toThrow();
  expect(calls).toBe(2);
  calls = 0;
  await expect(propose('Раз\nДва', fail, async () => {
    if (calls) throw new Error('Cancelled');
  })).rejects.toThrow('Cancelled');
  expect(calls).toBe(1);
});
