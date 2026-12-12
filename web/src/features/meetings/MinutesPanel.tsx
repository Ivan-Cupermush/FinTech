import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { meetingTime, type Meeting } from '@offix/core';
import { api, apiBlob, ApiError } from '../../lib/api';
import { useGoals, useUsers } from '../../lib/queries';
import { Button } from '../../ui/Button';
import { Preview, Recorder } from './Recorder';
import './minutes.css';

interface Draft {
  id: string;
  title: string;
  evidence: string;
  assignee: string;
  deadline: string;
  task_id?: string;
}
const stages = { queued: 'В очереди', transcribing: 'Распознаём речь', analyzing: 'Ищем поручения', ready: 'Расшифровка готова', failed: 'Не удалось обработать запись' };
interface Minutes {
  id: string;
  state: keyof typeof stages;
  transcript: string;
  drafts: Draft[];
  has_audio: boolean;
  audio_until: string;
  expires_at: string;
}
interface Result { enabled: boolean; minutes: Minutes | null }
interface AudioSelection {
  minutesId: string;
  blob: Blob;
  draftId?: string;
}
const message = (e: unknown) => e instanceof ApiError ? Object.values(e.fields)[0] || e.message : 'Не удалось выполнить действие';

function Review({ minutes, refresh, audio }: {
  minutes: Minutes;
  refresh: () => void;
  audio?: { selected?: AudioSelection; busy: boolean; open: (id: string) => void };
}) {
  const goals = useGoals('scope=all');
  const users = useUsers();
  const client = useQueryClient();
  const [goal, setGoal] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, fail] = useState('');
  const [done, setDone] = useState<string[]>([]);
  const pending = minutes.drafts.filter(d => !d.task_id && !done.includes(d.id));
  const [selected, setSelected] = useState<string[]>([]);
  if (!minutes.drafts.length) return <p>Подтверждённых поручений не найдено. Проверьте расшифровку.</p>;
  if (!pending.length) return <p role="status">Все поручения добавлены в цели.</p>;
  return <form className="stack" onSubmit={async e => {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    fail('');
    setBusy(true);
    try {
      for (const draft of pending.filter(d => selected.includes(d.id))) {
        await api('/tasks', { body: {
          title: data.get('title-' + draft.id), goal_id: goal,
          assignee_id: data.get('who-' + draft.id) || null, due_at: data.get('due-' + draft.id) || null,
          meeting_draft: { minutes_id: minutes.id, id: draft.id },
        } });
        setDone(old => [...old, draft.id]);
        setSelected(old => old.filter(id => id !== draft.id));
      }
    } catch (e) { fail(message(e)); }
    finally {
      setBusy(false);
      refresh();
      for (const key of ['tasks', 'goal', 'goals', 'roadmap', 'dashboard']) void client.invalidateQueries({ queryKey: [key] });
    }
  }}>
    <h3>Поручения · осталось {pending.length} из {minutes.drafts.length}</h3>
    <p className="muted">Сверьте с записью и отметьте нужные пункты. В цель попадут только название, исполнитель и срок. Можно выбрать разные цели по очереди.</p>
    {pending.map((d, i) => {
      const timestamp = /^\[(\d{2,3}):([0-5]\d)\]/.exec(d.evidence);
      const position = timestamp ? Number(timestamp[1]) * 60 + Number(timestamp[2]) : undefined;
      return <div key={d.id} className="minutes-draft stack">
        <label className="minutes-check">
          <input type="checkbox" disabled={busy} checked={selected.includes(d.id)} onChange={e =>
            setSelected(e.target.checked ? [...selected, d.id] : selected.filter(id => id !== d.id))} />
          Поручение {i + 1}
        </label>
        <blockquote>{d.evidence}</blockquote>
        {audio && timestamp && (audio.selected?.draftId === d.id
          ? <Preview blob={audio.selected.blob} startAt={position} label={'Запись с ' + timestamp[0].slice(1, -1)} />
          : <div><Button size="sm" disabled={audio.busy || busy} onClick={() => audio.open(d.id)}>
            Открыть запись с {timestamp[0].slice(1, -1)}
          </Button></div>)}
        {(d.assignee || d.deadline) && <small>В разговоре упомянуты {[d.assignee, d.deadline].filter(Boolean).join(' · ')}</small>}
        <input className="input" disabled={busy} aria-label={'Название поручения ' + (i + 1)} name={'title-' + d.id} required={selected.includes(d.id)} maxLength={200} defaultValue={d.title} />
        <div className="minutes-row">
          <select className="input" aria-label="Исполнитель" name={'who-' + d.id} disabled={busy}>
            <option value="">Без исполнителя</option>
            {users.data?.filter(p => p.active && p.role !== 'observer').map(p => <option key={p.id} value={p.id}>{p.display_name}</option>)}
          </select>
          <input className="input" disabled={busy} aria-label="Срок" name={'due-' + d.id} type="date" />
        </div>
      </div>;
    })}
    <select className="input" aria-label="Цель" required disabled={busy} value={goal} onChange={e => setGoal(e.target.value)}>
      <option value="">Выберите цель</option>
      {goals.data?.map(g => <option key={g.id} value={g.id}>{g.title}</option>)}
    </select>
    {(goals.isError || users.isError) && <p role="alert">Не удалось загрузить список целей или исполнителей</p>}
    {error && <p className="field-error" role="alert">{error}</p>}
    <Button type="submit" variant="primary" loading={busy} disabled={!goal || !selected.length}>Добавить в цель · {selected.length}</Button>
  </form>;
}

export function MinutesPanel({ meeting, onDirty }: { meeting: Meeting; onDirty: (value: boolean) => void }) {
  const path = '/meetings/' + meeting.id + '/minutes';
  const [audio, setAudio] = useState<AudioSelection>();
  const [error, fail] = useState('');
  const [busy, setBusy] = useState(false);
  const q = useQuery({
    queryKey: ['minutes', meeting.id, meeting.organizer_id],
    queryFn: () => api<Result>(path), gcTime: 0, retry: false, refetchOnWindowFocus: false,
    refetchInterval: query => {
      const row = query.state.data?.minutes;
      return row ? (['ready', 'failed'].includes(row.state) ? 60000 : 5000) : false;
    },
  });
  const refresh = () => { void q.refetch(); };
  if (q.isPending) return <p>Загружаем материалы…</p>;
  if (!q.data) return <Button onClick={refresh}>Материалы недоступны · Повторить</Button>;
  const { minutes: row, enabled } = q.data;
  const canPlay = Boolean(row?.has_audio && enabled);
  const playback = canPlay && audio?.minutesId === row?.id ? audio : undefined;
  async function action(run: () => Promise<void>) {
    setBusy(true);
    fail('');
    try { await run(); }
    catch (e) { fail(message(e)); }
    finally { setBusy(false); }
  }
  function openAudio(draftId?: string) {
    if (!row || !canPlay || busy) return;
    if (playback) {
      setAudio({ ...playback, draftId });
    } else {
      void action(async () => setAudio({
        minutesId: row.id, blob: await apiBlob(path + '/audio'), draftId,
      }));
    }
  }
  return <section className="minutes stack" aria-label="Материалы совещания">
    {!enabled && <p>Запись отключена. Для включения администратору нужно настроить локальные модели и ключ хранения.</p>}
    {!row && enabled && <Recorder path={path} refresh={refresh} onDirty={onDirty} />}
    {row && <>
      <strong role="status">{stages[row.state]}</strong>
      <p className="muted">Только для ответственного · материалы до {meetingTime(row.expires_at)}</p>
      {canPlay && (playback && !playback.draftId ? <Preview blob={playback.blob} label="Запись совещания" /> :
        <Button disabled={busy} onClick={() => openAudio()}>Прослушать запись</Button>)}
      {row.transcript && <details><summary>Расшифровка с отметками времени</summary><pre>{row.transcript}</pre></details>}
      {row.state === 'failed' && enabled && <>
        <p>Проверьте звук, длительность и доступность локальных моделей.</p>
        <Button disabled={busy} onClick={() => action(async () => { await api(path + '/retry', { method: 'POST' }); refresh(); })}>Обработать ещё раз</Button>
      </>}
      {row.state === 'ready' && <Review key={row.id} minutes={row} refresh={refresh}
        audio={canPlay ? { selected: playback, busy, open: openAudio } : undefined} />}
      <div><Button variant="ghost" disabled={busy} onClick={() => {
        if (window.confirm('Удалить аудио, расшифровку и черновики? Задачи в целях сохранятся.')) void action(async () => {
          await api(path, { method: 'DELETE' });
          setAudio(undefined);
          refresh();
        });
      }}>Удалить материалы</Button></div>
    </>}
    {error && <p role="alert" className="field-error">{error}</p>}
  </section>;
}
