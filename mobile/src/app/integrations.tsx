import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Switch, View } from 'react-native';
import {
  INTEGRATION_KIND_LABELS, INTEGRATION_STATE_LABELS, SYNC_INTERVAL_LABELS,
  type Integration, type IntegrationRun, type IntegrationTestResult, type SandboxInfo,
} from '@offix/core';
import { useInvalidateWork, useMe } from '../lib/queries';
import { api, useSession } from '../lib/session';
import { ConnectionEditor } from '../ui/ConnectionEditor';
import { gated } from '../ui/modules';
import { Button, Card, Screen, Text } from '../ui/primitives';

function Access() {
  const me = useMe();
  if (me.data?.role !== 'owner' && me.data?.role !== 'admin') {
    return <Screen><Text>Настраивать подключения может владелец или администратор.</Text></Screen>;
  }
  return <Connections />;
}
export default gated('integrations', Access);

function Connections() {
  const { server } = useSession();
  const sandbox = useQuery({ queryKey: ['sandbox', server], queryFn: () => api<SandboxInfo>('/auth/sandbox') });
  const list = useQuery({ queryKey: ['integrations'], queryFn: () => api<Integration[]>('/integrations') });
  const [editor, setEditor] = useState<Integration | 'new' | null>(null);
  const readonly = sandbox.data?.enabled !== false || sandbox.isError;
  if (editor) return <ConnectionEditor existing={editor === 'new' ? undefined : editor} readonly={readonly}
    onClose={() => setEditor(null)} onSaved={() => { setEditor(null); void list.refetch(); }} />;
  return <Screen refreshing={list.isRefetching} onRefresh={() => { void list.refetch(); void sandbox.refetch(); }}>
    <Text variant="h2">Источники показателей</Text>
    <Text tone="muted">1С передаёт данные документов и регистров. Moodle показывает долю слушателей, завершивших курс.</Text>
    {readonly && <Text tone="warn">{sandbox.data?.enabled ? 'Песочница общая. Можно изучить настройки без ввода рабочих паролей.' : 'Проверяем тип сервера. Изменения пока недоступны.'}</Text>}
    <Button title={readonly ? 'Посмотреть настройки' : 'Добавить подключение'} variant="accent" onPress={() => setEditor('new')} />
    {list.isError && <Button title="Повторить загрузку подключений" variant="secondary" onPress={() => list.refetch()} />}
    {list.data?.map((row) => <Connection key={row.id} row={row} readonly={readonly} edit={() => setEditor(row)} />)}
  </Screen>;
}

function Connection({ row, readonly, edit }: { row: Integration; readonly: boolean; edit: () => void }) {
  const qc = useQueryClient();
  const invalidate = useInvalidateWork();
  const [history, setHistory] = useState(false);
  const [busy, setBusy] = useState('');
  const [confirm, setConfirm] = useState<'sync' | 'delete' | null>(null);
  const [message, setMessage] = useState('');
  const path = '/integrations/' + row.id;
  const runs = useQuery({ queryKey: ['integrations', row.id, 'runs'], enabled: history, queryFn: () => api<IntegrationRun[]>(path + '/runs') });
  async function perform(action: 'test' | 'sync' | 'delete' | 'toggle') {
    if (busy || readonly) return;
    setBusy(action);
    setConfirm(null);
    setMessage('');
    try {
      if (action === 'test') {
        const r = await api<IntegrationTestResult>(path + '/test', { method: 'POST' });
        setMessage(r.message + ' · Записей ' + r.records);
        return;
      }
      if (action === 'sync') {
        const { run } = await api<{ run: IntegrationRun }>(path + '/sync', { method: 'POST' });
        setMessage(run.error || 'Добавлено замеров — ' + run.imported + ', пропущено — ' + run.skipped);
        await invalidate();
      } else if (action === 'delete') await api(path, { method: 'DELETE' });
      else await api(path, { method: 'PATCH', body: { enabled: !row.enabled } });
      await qc.invalidateQueries({ queryKey: ['integrations'] });
    } catch (e) { setMessage((e as Error).message); }
    finally { setBusy(''); }
  }
  return <Card>
    <Text variant="eyebrow" tone="muted">{INTEGRATION_KIND_LABELS[row.kind].title} · {INTEGRATION_STATE_LABELS[row.state]}</Text>
    <Text variant="title">{row.name}</Text>
    <Text>{row.goal.title} · {row.metric.name}</Text>
    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
      <Text>{SYNC_INTERVAL_LABELS[row.interval_hours]}</Text>
      <Switch accessibilityLabel="Автосинхронизация" value={row.enabled} disabled={readonly || !!busy} onValueChange={() => perform('toggle')} />
    </View>
    {!!row.last_error && <Text tone="bad">{row.last_error}</Text>}
    {!!message && <Text accessibilityLiveRegion="polite">{message}</Text>}
    <Button title="Настройки" variant="secondary" disabled={!!busy} onPress={edit} />
    {!readonly && <>
      <Button title="Проверить подключение" variant="secondary" disabled={!!busy} loading={busy === 'test'} onPress={() => perform('test')} />
      <Button title="Синхронизировать" disabled={!!busy} loading={busy === 'sync'} onPress={() => setConfirm('sync')} />
    </>}
    <Button title={history ? 'Свернуть историю' : 'История запусков'} variant="ghost" onPress={() => setHistory(!history)} />
    {history && <>
      {runs.isError && <Button title="Повторить" onPress={() => runs.refetch()} />}
      {runs.data?.length === 0 && <Text tone="muted">Пока нет запусков</Text>}
      {runs.data?.map((r) => <View key={r.id}>
        <Text variant="small">{new Date(r.started_at).toLocaleString('ru-RU')} · {r.trigger === 'manual' ? 'Вручную' : 'По расписанию'}</Text>
        <Text variant="caption" tone={r.status === 'error' ? 'bad' : 'muted'}>{r.status === 'running' ? 'Выполняется…' : r.error || 'Добавлено ' + r.imported + ' · Пропущено ' + r.skipped}</Text>
      </View>)}
    </>}
    {!readonly && !confirm && <Button title="Удалить подключение" variant="danger" disabled={!!busy} onPress={() => setConfirm('delete')} />}
    {confirm && <>
      <Text>{confirm === 'sync' ? 'Записать новые замеры в «' + row.metric.name + '»?' : 'Удалить подключение «' + row.name + '»?'}</Text>
      <Button title="Подтвердить" variant={confirm === 'sync' ? 'accent' : 'danger'} onPress={() => perform(confirm)} />
      <Button title="Отмена" variant="ghost" onPress={() => setConfirm(null)} />
    </>}
  </Card>;
}
