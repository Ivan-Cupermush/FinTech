import { useQuery } from '@tanstack/react-query';
import * as DocumentPicker from 'expo-document-picker';
import { useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import {
  formatRub, GOAL_LINK_MEASURE_LABELS, type KpiFilePreview, type KpiFileResult, type SalesAlias,
  type SalesGoalLink, type SalesPerson, type SalesUnmatched,
} from '@offix/core';
import { ApiError, newIdempotencyKey } from '../../lib/client';
import { discardPickerCopy, uploadPicked } from '../../lib/files';
import type { PickedFile } from '../../lib/media';
import { salesToday, sk } from '../../lib/sales';
import { useSalesMonth, useSalesRefresh } from '../../lib/sales-api';
import { linkSettings, sheetFields, type GoalTargets } from '../../lib/sales-sources';
import { api } from '../../lib/session';
import { gated } from '../../ui/modules';
import { LiquidSegmented } from '../../ui/fx/LiquidSegmented';
import { Button, Card, Input, Screen, Text } from '../../ui/primitives';

function Sources() {
  const params = useLocalSearchParams<{ month?: string }>();
  const month = params.month && /^\d{4}-(0[1-9]|1[0-2])$/.test(params.month) ? params.month : salesToday().slice(0, 7);
  const q = useSalesMonth(month);
  const can = q.data?.can;
  const [picked, setPicked] = useState('');
  const options = [
    ...(can?.kpi_file ? [{ value: 'files', label: 'Excel' }] : []),
    ...(can?.reports ? [{ value: 'aliases', label: 'Имена' }, { value: 'goals', label: 'Цели' }] : []),
  ];
  const section = options.find((opt) => opt.value === picked)?.value ?? options[0]?.value;
  return <Screen>
    {q.isPending && <Text>Загрузка…</Text>}
    {q.isError && <Button title="Повторить загрузку" onPress={() => q.refetch()} />}
    {can && !section && <Text>Нет прав на настройку источников продаж.</Text>}
    {options.length > 1 && <LiquidSegmented value={section ?? ''} options={options} onChange={setPicked} label="Источники" />}
    {section === 'files' && <KpiExcel />}
    {section === 'aliases' && <Aliases />}
    {section === 'goals' && <GoalLinks />}
  </Screen>;
}
export default gated('sales', Sources);

function message(e: unknown) {
  return (e instanceof ApiError && Object.values(e.fields)[0]) || (e instanceof Error ? e.message : 'Повторите попытку');
}

function PersonChoice({ people, selected, pick }: { people: SalesPerson[]; selected: string; pick: (id: string) => void }) {
  const [search, setSearch] = useState('');
  return <>
    <Input label="Найти сотрудника" value={search} onChangeText={setSearch} />
    {people.filter((p) => p.name.toLowerCase().includes(search.trim().toLowerCase())).map((p) =>
      <Button key={p.id} title={p.name + (p.position ? ' · ' + p.position : '')} variant={p.id === selected ? 'accent' : 'secondary'} onPress={() => pick(p.id)} />)}
  </>;
}

function KpiExcel() {
  const refresh = useSalesRefresh();
  const [pending, setPending] = useState<{ file: PickedFile; preview: KpiFilePreview }>();
  const [month, setMonth] = useState('');
  const [who, setWho] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [results, setResults] = useState<KpiFileResult[]>([]);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; };
  }, []);
  useEffect(() => () => { if (pending) discardPickerCopy(pending.file.uri); }, [pending]);
  const path = '/sales/kpi-files';
  async function pick() {
    let copy: string | undefined;
    setError('');
    setBusy(true);
    try {
      const result = await DocumentPicker.getDocumentAsync({ copyToCacheDirectory: true, base64: false, multiple: false });
      if (result.canceled) return;
      const a = result.assets[0]!;
      copy = a.uri;
      if (!alive.current) return;
      if (!/\.xlsx$/i.test(a.name)) throw new Error('Выберите книгу Excel в формате .xlsx');
      const file: PickedFile = { key: newIdempotencyKey(), name: a.name, uri: a.uri, file: a.file, size: a.size ?? null,
        mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' };
      const preview = await uploadPicked<KpiFilePreview>(file, { path, fields: [['dry_run', 'true']] });
      if (!alive.current) return;
      const single = preview.sheets.length === 1 ? preview.sheets[0] : undefined;
      setMonth(single?.month ?? '');
      setWho(single?.suggested_user?.id ?? '');
      setPending({ file, preview });
      copy = undefined;
      setResults([]);
    } catch (e) { setError(message(e)); }
    finally { if (copy) discardPickerCopy(copy); setBusy(false); }
  }
  async function save() {
    if (!pending || busy) return;
    setBusy(true);
    setError('');
    try {
      const fields = sheetFields(pending.preview, who, month);
      const r = await uploadPicked<{ results: KpiFileResult[] }>(pending.file, { path, fields });
      setResults(r.results);
      setPending(undefined);
      await refresh();
    } catch (e) { setError(message(e)); }
    finally { setBusy(false); }
  }
  return <>
    <Text variant="h2">Планы и выплаты</Text>
    {!pending && <Card>
      <Text>Загрузите книгу KPI на текущий сервер для проверки. Перед сохранением сверьте листы, сотрудников и месяц.</Text>
      <Text tone="warn" variant="small">В общую песочницу загружайте только учебные данные.</Text>
      <Button title="Выбрать Excel и проверить" variant="accent" onPress={pick} loading={busy} />
    </Card>}
    {pending && <>
      <Text variant="title">{pending.file.name}</Text>
      {pending.preview.sheets.map((s) => <Card key={s.sheet}>
        <Text variant="title">{s.sheet} · {s.month ?? 'Месяц не указан'}</Text>
        <Text>{s.employee} → {s.suggested_user?.name ?? 'Нужно сопоставить'}</Text>
        {s.warnings.map((w, i) => <Text key={i} tone="warn">{w}</Text>)}
        {s.metrics.map((m, i) => <View key={i}>
          <Text>{m.name} · план {m.plan} · факт {m.fact ?? '—'}</Text>
          <Text variant="small" tone="muted">{m.rule} {m.payment !== null ? '· ' + formatRub(m.payment) : ''}</Text>
        </View>)}
      </Card>)}
      <Card>
        {pending.preview.sheets.length === 1 && <PersonChoice people={pending.preview.people} selected={who} pick={setWho} />}
        <Input label="Месяц для всех листов" placeholder="Из файла" value={month} onChangeText={setMonth} maxLength={7} hint="ГГГГ-ММ. Оставьте пустым, чтобы взять месяцы из файла." />
        <Text tone="warn" variant="small">Совпадающие показатели за выбранный месяц будут обновлены.</Text>
        <Button title="Подтвердить загрузку" loading={busy} onPress={save} />
        <Button title="Отмена" variant="ghost" disabled={busy} onPress={() => { setError(''); setPending(undefined); }} />
      </Card>
    </>}
    {results.map((r) => <Card key={r.sheet}>
      <Text variant="title">{r.user?.name ?? r.employee} · {r.month}</Text>
      <Text tone={r.error ? 'bad' : 'good'}>{r.error ?? 'Создано ' + r.created + ' · Обновлено ' + r.replaced}</Text>
    </Card>)}
    {!!error && <Text tone="bad">{error}</Text>}
  </>;
}

function useSource<T>(path: string) {
  return useQuery({ queryKey: [...sk.all, 'source', path], queryFn: () => api<T>('/sales/' + path) });
}

function Confirm({ label, perform, done }: { label: string; perform: () => Promise<unknown>; done?: () => void }) {
  const refresh = useSalesRefresh();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [confirm, setConfirm] = useState(false);
  async function submit() {
    if (busy) return;
    setBusy(true);
    setError('');
    try { await perform(); await refresh(); setConfirm(false); done?.(); }
    catch (e) { setError(message(e)); }
    finally { setBusy(false); }
  }
  return <>
    {confirm && <Text>{label}? Ранее загруженные данные будут пересчитаны.</Text>}
    <Button title={confirm ? 'Подтвердить' : label} variant={confirm ? 'accent' : 'secondary'} loading={busy}
      onPress={() => confirm ? void submit() : setConfirm(true)} />
    {confirm && <Button title="Отмена" disabled={busy} variant="ghost" onPress={() => { setConfirm(false); setError(''); }} />}
    {!!error && <Text tone="bad">{error}</Text>}
  </>;
}

function Aliases() {
  const unmatched = useSource<SalesUnmatched[]>('unmatched');
  const current = useSource<SalesAlias[]>('aliases');
  const people = useSource<SalesPerson[]>('people?for=sales_reports');
  const [name, setName] = useState('');
  const [id, setId] = useState('');
  const who = people.data?.find((p) => p.id === id);
  return <>
    <Text variant="h2">Менеджеры из 1С</Text>
    <Text tone="muted">Сопоставление действует для прошлых и будущих отчётов.</Text>
    {[unmatched, current, people].some((q) => q.isError) && <Button title="Повторить загрузку" onPress={() => { void unmatched.refetch(); void current.refetch(); void people.refetch(); }} />}
    <Card>
      {unmatched.data?.map((row) => <Button key={row.name} title={row.name + ' · ' + formatRub(row.revenue)} variant="secondary" onPress={() => setName(row.name)} />)}
      <Input label="Имя из отчёта" value={name} onChangeText={setName} maxLength={255} />
      {!!name.trim() && <PersonChoice people={people.data ?? []} selected={id} pick={setId} />}
      {!!name.trim() && who && <Confirm key={name + id} label={'Связать «' + name + '» с ' + who.name}
        perform={() => api('/sales/aliases', { body: { name: name.trim(), user_id: id } })}
        done={() => { setName(''); setId(''); }} />}
    </Card>
    {current.data?.map((a) => <Card key={a.id}>
      <Text>{a.name} → {a.user.name}</Text>
      <Confirm label="Снять сопоставление" perform={() => api('/sales/aliases/' + a.id, { method: 'DELETE' })} />
    </Card>)}
  </>;
}

function GoalLinks() {
  const list = useSource<SalesGoalLink[]>('goal-links');
  const targets = useSource<GoalTargets>('goal-links/targets');
  const [metric, setMetric] = useState('');
  const [measure, setMeasure] = useState<SalesGoalLink['measure']>('revenue');
  const [unit, setUnit] = useState('');
  const t = targets.data;
  const chosen = t?.metrics.find((m) => m.metric_id === metric);
  const selectedUnit = t?.units.find((u) => u.id === unit);
  return <>
    <Text variant="h2">Замеры из продаж</Text>
    <Text tone="muted">За каждый завершённый месяц в цель попадает один замер. При замене отчёта он пересчитывается.</Text>
    {(targets.isError || list.isError) && <Button title="Повторить загрузку" onPress={() => { void targets.refetch(); void list.refetch(); }} />}
    {list.data?.map((row) => <Card key={row.metric_id}>
      <Text variant="title">{row.goal_title}</Text>
      <Text>{row.metric_name} · {GOAL_LINK_MEASURE_LABELS[row.measure]}</Text>
      <Text variant="small" tone="muted">{row.unit_name ?? 'Вся компания'} · {row.last_month ?? 'Нет замеров'} · {row.last_value ?? '—'}</Text>
      {row.can_edit && <Confirm label="Отключить источник" perform={() => api('/sales/goal-links/' + row.metric_id, { method: 'DELETE' })} />}
    </Card>)}
    {t && <Card>
      <Text variant="title">Выбрать KPI цели</Text>
      {!t.metrics.length && <Text>Для связи нужны доступные KPI в рублях или штуках.</Text>}
      {t.metrics.map((m) => <Button key={m.metric_id} title={m.goal_title + ' · ' + m.metric_name} variant={metric === m.metric_id ? 'accent' : 'secondary'}
        onPress={() => { setMetric(m.metric_id); setMeasure(m.unit === 'rub' ? 'revenue' : 'quantity'); setUnit(''); }} />)}
      {chosen && <>
        <Text variant="title">Что считать</Text>
        {(chosen.unit === 'rub' ? ['revenue'] as const : ['quantity', 'clients'] as const).map((value) =>
          <Button key={value} title={GOAL_LINK_MEASURE_LABELS[value]} variant={measure === value ? 'accent' : 'secondary'} onPress={() => setMeasure(value)} />)}
        <Text variant="title">Подразделение</Text>
        {t.company && <Button title="Вся компания" variant={!unit ? 'accent' : 'secondary'} onPress={() => setUnit('')} />}
        {t.units.map((u) => <Button key={u.id} title={u.name} variant={unit === u.id ? 'accent' : 'secondary'} onPress={() => setUnit(u.id)} />)}
        {(selectedUnit || (!unit && t.company)) && <Confirm key={metric + measure + unit}
          label={'Записывать «' + GOAL_LINK_MEASURE_LABELS[measure] + '» в «' + chosen.metric_name + '» · ' + (selectedUnit?.name ?? 'Вся компания')}
          perform={() => api('/sales/goal-links', { body: linkSettings(t, metric, measure, unit) })} done={() => setMetric('')} />}
      </>}
    </Card>}
  </>;
}
