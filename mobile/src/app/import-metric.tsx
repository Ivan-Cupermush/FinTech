import { useQuery } from '@tanstack/react-query';
import * as DocumentPicker from 'expo-document-picker';
import { File, Paths } from 'expo-file-system';
import { router, useLocalSearchParams } from 'expo-router';
import { useMemo, useState } from 'react';
import { Platform, View } from 'react-native';
import { observationDay, planImport, UNITS, type ParsedTable, type GoalCard } from '@offix/core';
import { MAX_TABLE_SIZE, readTable } from '../lib/metric-table';
import { useInvalidateWork, useRoadmap } from '../lib/queries';
import { retryKey } from '../lib/retry-key';
import { api } from '../lib/session';
import { Button, Card, Input, Screen, Text } from '../ui/primitives';

export default function ImportMetric() {
  const { goalId } = useLocalSearchParams<{ goalId: string }>();
  const q = useRoadmap(goalId);
  const g = q.data?.goal;
  if (!g?.permissions.record || g.status === 'draft' || !g.metrics.length) {
    return <Screen><Text>{q.isFetching ? 'Загрузка…' : 'Запись замеров недоступна для этой цели'}</Text></Screen>;
  }
  return <Importer key={g.id} goal={g} />;
}

async function readFile(asset: DocumentPicker.DocumentPickerAsset) {
  const file = Platform.OS === 'web' ? asset.file : new File(asset.uri);
  if (!file) throw new Error('Не удалось открыть файл');
  try {
    if (!/\.(csv|txt|tsv)$/i.test(asset.name)) throw new Error('В Excel сохраните файл как CSV UTF-8');
    if (file.size > MAX_TABLE_SIZE) throw new Error('Выберите файл до 512 КБ');
    return await file.text();
  } finally {
    if (Platform.OS !== 'web' && file instanceof File && file.uri.startsWith(Paths.cache.uri + 'DocumentPicker/')) {
      try { file.delete(); } catch { /* Временной копией управляет кэш ОС. */ }
    }
  }
}

function Importer({ goal }: { goal: GoalCard }) {
  const invalidate = useInvalidateWork();
  const [key] = useState(retryKey);
  const [mid, setMid] = useState('');
  const metric = goal.metrics.find((m) => m.id === mid) ?? goal.metrics.find((m) => m.is_primary) ?? goal.metrics[0]!;
  const unit = UNITS[metric.unit].short;
  const path = '/goals/' + goal.id + '/metrics/' + metric.id + '/observations';
  const history = useQuery({ queryKey: ['roadmap', goal.id, 'observations', metric.id],
    queryFn: () => api<{ observed_at: string }[]>(path) });
  const [table, setTable] = useState<ParsedTable | null>(null);
  const [pasted, setPasted] = useState('');
  const [date, setDate] = useState<number | null>(null);
  const [value, setValue] = useState<number | null>(null);
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [success, setSuccess] = useState('');
  const [page, setPage] = useState(0);
  const plan = useMemo(() => {
    if (!history.data || !table || date === null || value === null || date === value) return null;
    return planImport(table, date, value, { unit: metric.unit, now: new Date(), existingDays: history.data.map((o) => observationDay(o.observed_at)) });
  }, [table, date, value, metric.unit, history.data]);
  function load(text: string, source: string) {
    setTable(null);
    setError('');
    try {
      const t = readTable(text);
      setDate(t.dateCol);
      setValue(t.valueCol);
      setNote(source);
      setPage(0);
      setTable(t);
    } catch (e) { setError((e as Error).message); }
  }
  async function pick() {
    try {
      const result = await DocumentPicker.getDocumentAsync({ copyToCacheDirectory: true, multiple: false, base64: false });
      if (result.canceled) return;
      const asset = result.assets[0]!;
      load(await readFile(asset), asset.name);
    } catch (e) { setError((e as Error).message); }
  }
  async function save() {
    if (!plan?.counts.ok || busy) return;
    setBusy(true);
    setError('');
    try {
      const body = { rows: plan.observations, note: note.trim() || null };
      const r = await api<{ imported: number; skipped: number }>(path + '/import', { body, idempotencyKey: key({ path, body }) });
      setSuccess('Добавлено замеров — ' + r.imported + '. Пропущено — ' + (r.skipped + plan.counts.duplicate + plan.counts.error) + '.');
      await invalidate();
    } catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  }
  if (success) return <Screen><Card><Text variant="h2">{success}</Text><Button title="К цели" onPress={() => router.canGoBack() ? router.back() : router.replace('/goals')} /></Card></Screen>;
  return <Screen>
    <Text variant="title">{goal.title}</Text>
    <Card>
      <Text variant="eyebrow" tone="muted">Показатель и единица измерения</Text>
      {goal.metrics.map((m) => <Button key={m.id} disabled={busy} title={m.name + ' · ' + UNITS[m.unit].short}
        variant={m.id === metric.id ? 'accent' : 'secondary'} onPress={() => { setMid(m.id); setPage(0); setError(''); }} />)}
    </Card>
    {history.isError && <Button title="Повторить загрузку истории замеров" variant="secondary" onPress={() => history.refetch()} />}
    {!table ? <Card>
      <Button title="Выбрать файл" variant="accent" onPress={pick} />
      <Text tone="muted" variant="small">CSV или TSV до 512 КБ, кодировка UTF-8. Можно вставить ячейки из Excel.</Text>
      <Input label="Данные из таблицы" multiline value={pasted} onChangeText={setPasted} placeholder={'Дата;Значение\n01.12.2026;25'} />
      <Button title="Проверить строки" disabled={!pasted.trim()} variant="secondary" onPress={() => load(pasted, '')} />
    </Card> : <>
      <Card>
        <Input label="Источник замеров" maxLength={1000} value={note} onChangeText={setNote} />
        {(['Дата', 'Значение, ' + unit]).map((label, k) => <View key={label} style={{ gap: 6 }}>
          <Text variant="small">{label}</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
            {table.columns.map((col, i) => <Button key={i} title={col.slice(0, 60)} disabled={busy}
              variant={(k === 0 ? date : value) === i ? 'accent' : 'secondary'}
              onPress={() => { (k === 0 ? setDate : setValue)(i); setPage(0); }} />)}
          </View>
        </View>)}
        {date === value && date !== null && <Text tone="bad">Выберите разные колонки.</Text>}
        <Button title="Выбрать другую таблицу" disabled={busy} variant="ghost" onPress={() => { setTable(null); setError(''); }} />
      </Card>
      {plan && <Card>
        <Text variant="title">К загрузке — {plan.counts.ok}</Text>
        <Text tone="muted">Повторов — {plan.counts.duplicate} · Ошибок — {plan.counts.error}</Text>
        {plan.rows.slice(page * 8, (page + 1) * 8).map((row) => <View key={row.line}>
          <Text variant="small" numberOfLines={2}>{row.line}. {row.rawDate} · {row.rawValue} {unit}</Text>
          {!!row.reason && <Text variant="caption" tone={row.status === 'error' ? 'bad' : 'warn'}>{row.reason}</Text>}
        </View>)}
        {plan.rows.length > 8 && <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
          <Button title="Назад" variant="ghost" disabled={!page} onPress={() => setPage(page - 1)} />
          <Button title="Далее" variant="ghost" disabled={(page + 1) * 8 >= plan.rows.length} onPress={() => setPage(page + 1)} />
        </View>}
        <Button title={'Импортировать · ' + plan.counts.ok} variant="accent" disabled={!plan.counts.ok || history.isError} loading={busy} onPress={save} />
      </Card>}
    </>}
    {!!error && <Text tone="bad" accessibilityRole="alert">{error}</Text>}
  </Screen>;
}
