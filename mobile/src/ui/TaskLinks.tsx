import { useState } from 'react';
import { wouldCreateCycle, type TaskDetail } from '@offix/core';
import { ApiError } from '../lib/client';
import { useInvalidateWork, useRoadmap } from '../lib/queries';
import { api } from '../lib/session';
import { Button, Card, Text } from './primitives';

export function TaskLinks({ task }: { task: TaskDetail }) {
  const [expanded, setExpanded] = useState(false);
  if (!task.permissions?.edit || task.archived || task.kind !== 'task' || !task.goal_ids.length) return null;
  return <Card>
    <Button title={expanded ? 'Свернуть' : 'Изменить связи'} variant="secondary" onPress={() => setExpanded(!expanded)} />
    {expanded && <Editor task={task} />}
  </Card>;
}

function Editor({ task }: { task: TaskDetail }) {
  const [goal, setGoal] = useState(task.goal_ids[0]!);
  const plan = useRoadmap(goal);
  const invalidate = useInvalidateWork();
  const [remove, setRemove] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const before = task.dependencies.filter((d) => d.direction === 'before');
  const current = new Set(before.map((d) => d.id));
  const options = plan.data?.tasks.filter((t) => t.kind === 'task' && !t.archived && t.status !== 'cancelled' && t.status !== 'done'
      && !current.has(t.id) && !wouldCreateCycle(plan.data.edges, t.id, task.id));
  async function change(id: string, deleting = false) {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const path = '/tasks/' + task.id + '/dependencies';
      if (deleting) await api(path + '/' + id, { method: 'DELETE' });
      else await api(path, { body: { depends_on: id } });
      setRemove('');
      await invalidate();
    } catch (e) {
      setError((e instanceof ApiError && e.fields.depends_on) || (e as Error).message);
    } finally { setBusy(false); }
  }
  return <>
    {task.goal_ids.length > 1 && task.goal_ids.map((id, i) => <Button key={id} title={'План ' + (i + 1)}
      variant={goal === id ? 'accent' : 'secondary'} onPress={() => setGoal(id)} />)}
    {!!before.length && <Text variant="small">Текущие предшественники</Text>}
    {before.map((d) => remove === d.id ? <Button key={d.id} title={'Подтвердить снятие связи с «' + d.title + '»'} variant="danger" disabled={busy} onPress={() => change(d.id, true)} />
      : <Button key={d.id} variant="ghost" title={'Снять связь · ' + d.title} disabled={busy} onPress={() => setRemove(d.id)} />)}
    {!!remove && <Button title="Отмена" variant="secondary" disabled={busy} onPress={() => setRemove('')} />}
    {plan.data && <Text variant="title">{plan.data.goal.title}</Text>}
    {plan.isError && <Button title="Повторить загрузку плана" onPress={() => plan.refetch()} />}
    {options && <Text variant="small" tone="muted">{options.length ? 'Начать эту задачу после' : 'Других доступных предшественников в этом плане нет.'}</Text>}
    {options?.map((t) => <Button key={t.id} title={t.title} variant="secondary" disabled={busy} onPress={() => change(t.id)} />)}
    {!!error && <Text tone="bad">{error}</Text>}
  </>;
}
