import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import type { Task } from '@offix/core';
import { usePeople } from '../lib/chats';
import { ApiError } from '../lib/client';
import { prepareTask } from '../lib/plan-task';
import { useGoals, useInvalidateWork, useMe, useRoadmap } from '../lib/queries';
import { retryKey } from '../lib/retry-key';
import { api } from '../lib/session';
import { PeoplePicker } from '../ui/chats';
import { Button, Card, Input, Screen, Text } from '../ui/primitives';

export default function NewTask() {
  const { goalId } = useLocalSearchParams<{ goalId?: string }>();
  const me = useMe();
  if (!me.data || me.data.role === 'observer') {
    return <Screen><Text>{me.isPending ? 'Загрузка…' : 'Создание задач недоступно'}</Text></Screen>;
  }
  return <Editor me={me.data} initial={goalId ?? ''} />;
}

function Editor({ me, initial }: { me: { id: string; display_name: string }; initial: string }) {
  const invalidate = useInvalidateWork();
  const [key] = useState(retryKey);
  const [root, setRoot] = useState(initial);
  const [target, setTarget] = useState(initial);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [done, setDone] = useState('');
  const [start, setStart] = useState('');
  const [due, setDue] = useState('');
  const [after, setAfter] = useState<string[]>([]);
  const [assignee, setAssignee] = useState<{ id: string; display_name: string } | null>(me);
  const [pick, setPick] = useState<'person' | 'goal' | null>(null);
  const [search, setSearch] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const map = useRoadmap(root);
  const plan = map.data;
  const open = plan?.tasks.filter((t) => !['cancelled', 'done'].includes(t.status)) ?? [];
  const locations = plan ? [plan.goal, ...plan.subgoals] : [];
  function chooseGoal(id: string) {
    setRoot(id);
    setTarget(id);
    setAfter([]);
    setPick(null);
    setSearch('');
    setError('');
  }
  async function submit() {
    if (busy) return;
    setError('');
    setBusy(true);
    try {
      const body = prepareTask({ title, description, done, start, due, target, after, assignee: assignee?.id ?? null }, plan);
      const task = await api<Task>('/tasks', { body, idempotencyKey: key(body) });
      await invalidate();
      if (initial && root === initial && router.canGoBack()) router.back();
      else router.replace({ pathname: '/task/[id]', params: { id: task.id } });
    } catch (e) {
      setError((e instanceof ApiError && Object.values(e.fields)[0]) || (e instanceof Error ? e.message : 'Не удалось создать задачу'));
    } finally { setBusy(false); }
  }
  return (
    <Screen>
      <Card>
        <Input label="Что сделать" value={title} onChangeText={setTitle} placeholder="Название задачи" maxLength={300} />
        <Input label="Описание" value={description} onChangeText={setDescription} multiline placeholder="Детали и материалы" />
        <Input label="Как проверить результат" value={done} onChangeText={setDone} multiline placeholder="Критерий готовности" />
      </Card>
      <Card>
        <Text variant="eyebrow" tone="muted">Исполнитель</Text>
        <Button title={assignee?.display_name ?? 'Без исполнителя'} variant="secondary" onPress={() => { setPick(pick === 'person' ? null : 'person'); setSearch(''); }} />
        {pick === 'person' && <Assignee search={search} setSearch={setSearch} selected={assignee?.id}
          onSelect={(person) => { setAssignee(person); setPick(null); }} />}
        <View style={{ flexDirection: 'row', gap: 10 }}>
          <View style={{ flex: 1 }}><Input label="Начало" value={start} onChangeText={setStart} placeholder="ГГГГ-ММ-ДД" maxLength={10} /></View>
          <View style={{ flex: 1 }}><Input label="Срок" value={due} onChangeText={setDue} placeholder="ГГГГ-ММ-ДД" maxLength={10} /></View>
        </View>
      </Card>
      <Card>
        <Text variant="eyebrow" tone="muted">Цель</Text>
        <Button title={plan?.goal.title ?? (root ? (map.isError ? 'Цель недоступна' : 'Загружаем…') : 'Выбрать цель')} variant="secondary"
          onPress={() => { setPick(pick === 'goal' ? null : 'goal'); setSearch(''); }} />
        {pick === 'goal' && <GoalSelect search={search} setSearch={setSearch} choose={chooseGoal} />}
        {plan && !plan.goal.permissions.edit && <Text tone="bad">Выберите цель, которую вы можете редактировать.</Text>}
        {locations.length > 1 && <>
          <Text variant="small">Добавить в план</Text>
          {locations.map((g) => <Button key={g.id} variant={target === g.id ? 'accent' : 'secondary'} title={g.id === root ? 'В саму цель' : g.title} onPress={() => setTarget(g.id)} />)}
        </>}
        {!!open.length && <>
          <Text variant="title">Начать после</Text>
          <Text variant="small" tone="muted">Отметьте задачи, от которых зависит начало этой работы.</Text>
          {open.map((t) => {
            const checked = after.includes(t.id);
            return <Button key={t.id} title={(checked ? '✓ ' : '') + t.title} variant={checked ? 'accent' : 'secondary'}
              onPress={() => setAfter(checked ? after.filter((id) => id !== t.id) : [...after, t.id])} />;
          })}
        </>}
        {plan && !open.length && <Text variant="small" tone="muted">Когда в плане появятся другие задачи, их можно будет выбрать как предшественников.</Text>}
      </Card>
      {!!error && <Text tone="bad" accessibilityRole="alert">{error}</Text>}
      <Button title="Создать задачу" variant="accent" disabled={!title.trim() || (!!root && !plan?.goal.permissions.edit)} loading={busy} onPress={submit} />
    </Screen>
  );
}

interface Search { search: string; setSearch: (q: string) => void }

function GoalSelect({ search, setSearch, choose }: Search & { choose: (id: string) => void }) {
  const goals = useGoals('');
  return <>
    <Input label="Поиск по целям" value={search} onChangeText={setSearch} />
    <Button title="Без цели" variant="ghost" onPress={() => choose('')} />
    {goals.isError && <Text tone="bad">Не удалось загрузить цели</Text>}
    {goals.data?.filter((g) => g.title.toLowerCase().includes(search.trim().toLowerCase())).map((g) =>
      <Button key={g.id} title={g.title} variant="secondary" onPress={() => choose(g.id)} />)}
  </>;
}

function Assignee({ search, setSearch, selected, onSelect }: Search & { selected?: string; onSelect: (p: { id: string; display_name: string } | null) => void }) {
  const people = usePeople(search.trim());
  return <>
    <Input label="Имя или должность" value={search} onChangeText={setSearch} />
    <Button title="Без исполнителя" variant="ghost" onPress={() => onSelect(null)} />
    {people.isError && <Text tone="bad">Не удалось загрузить сотрудников</Text>}
    <PeoplePicker people={(people.data ?? []).filter((p) => p.role !== 'observer')} single selected={selected ? [selected] : []}
      onToggle={(id) => { const p = people.data?.find((person) => person.id === id); if (p) onSelect(p); }} />
  </>;
}
