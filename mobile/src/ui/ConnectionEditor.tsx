import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Switch, View } from 'react-native';
import {
  INTEGRATION_KIND_LABELS, ONEC_AGGREGATES, ONEC_AGGREGATE_LABELS, SYNC_INTERVALS,
  SYNC_INTERVAL_LABELS, UNITS, redactSecret, type Integration, type IntegrationTarget,
  type IntegrationTestResult, type OneCConfig,
} from '@offix/core';
import { ApiError } from '../lib/client';
import { connectionConfig, connectionRequest, defaults, type ConnectionForm } from '../lib/connection';
import { api } from '../lib/session';
import { LiquidSegmented } from './fx/LiquidSegmented';
import { Button, Card, Input, Screen, Text } from './primitives';

interface Props {
  existing?: Integration;
  readonly: boolean;
  onClose: () => void;
  onSaved: () => void;
}

export function ConnectionEditor({ existing, readonly, onClose, onSaved }: Props) {
  const targets = useQuery({ queryKey: ['integrations', 'targets'], queryFn: () => api<IntegrationTarget[]>('/integrations/targets') });
  const [form, set] = useState(() => defaults(existing));
  const [secret, setSecret] = useState('');
  const [busy, setBusy] = useState('');
  const [status, setStatus] = useState('');
  const [search, setSearch] = useState('');
  const [choosing, setChoosing] = useState(!existing);
  const onec = form.kind === 'onec';
  const options = (targets.data ?? []).filter((t) => onec || t.unit === 'percent');
  const current = options.find((t) => t.metric_id === form.metric);
  const update = (patch: Partial<ConnectionForm>) => {
    setStatus('');
    set((prev) => ({ ...prev, ...patch }));
  };
  const source = (patch: Partial<OneCConfig>) => update({ source: { ...form.source, ...patch } });
  const test = async (save: boolean) => {
    if (busy) return;
    setStatus('');
    setBusy(save ? 'save' : 'test');
    try {
      if (readonly) {
        connectionConfig(form);
        setStatus('Формат настроек верный. В песочнице данные не отправляются.');
        return;
      }
      const body = connectionRequest(form, secret, options, !save, existing);
      if (save) {
        await api(existing ? '/integrations/' + existing.id : '/integrations', { method: existing ? 'PATCH' : 'POST', body });
        setSecret('');
        onSaved();
      } else {
        const result = await api<IntegrationTestResult>('/integrations/test', { body });
        setStatus(redactSecret(result.message, secret) + ' · Записей ' + result.records + ', с ошибками ' + result.invalid);
      }
    } catch (e) {
      const field = e instanceof ApiError ? Object.values(e.fields)[0] : '';
      setStatus(redactSecret(field || (e as Error).message, secret));
    } finally { setBusy(''); }
  };
  return <Screen>
    <Button title="К списку подключений" variant="ghost" disabled={!!busy} onPress={onClose} />
    {!existing && <LiquidSegmented label="Система" value={form.kind}
      options={[{ value: 'onec', label: '1С' }, { value: 'moodle', label: 'Moodle' }]}
      onChange={(kind) => { setSecret(''); set(defaults()); update({ kind }); setChoosing(true); }} />}
    <Card>
      <Text variant="title">{INTEGRATION_KIND_LABELS[form.kind].title}</Text>
      <Text variant="small" tone="muted">{INTEGRATION_KIND_LABELS[form.kind].hint}</Text>
      {readonly && <Text tone="warn">Используйте вымышленные данные. Здесь доступна только локальная проверка формата.</Text>}
      <Input label="Название подключения" value={form.name} maxLength={120} onChangeText={(name) => update({ name })} />
      <Input label="Адрес сервиса" value={form.base} placeholder="https://…" autoCapitalize="none" autoCorrect={false} keyboardType="url" onChangeText={(base) => update({ base })} />
      {onec && <Input label="Пользователь 1С" value={form.username} autoCapitalize="none" autoCorrect={false} maxLength={120} onChangeText={(username) => update({ username })} />}
      {!readonly && <Input label={onec ? 'Пароль' : 'Токен Moodle'} value={secret} maxLength={500}
        placeholder={existing?.secret_mask ? 'Оставьте пустым, чтобы сохранить' : undefined}
        secureTextEntry autoComplete="off" autoCapitalize="none" autoCorrect={false}
        onChangeText={(v) => { setStatus(''); setSecret(v); }} />}
    </Card>
    {onec ? <Card>
      <Input label="Документ или регистр" value={form.source.entity} placeholder="Document_Договор" onChangeText={(entity) => source({ entity })} />
      <Input label="Поле даты" value={form.source.date_field} onChangeText={(date_field) => source({ date_field })} />
      <Text variant="small" tone="muted">Значение за день</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
        {ONEC_AGGREGATES.map((aggregate) => <Button key={aggregate} title={ONEC_AGGREGATE_LABELS[aggregate]}
          variant={form.source.aggregate === aggregate ? 'accent' : 'secondary'} onPress={() => source({ aggregate })} />)}
      </View>
      {form.source.aggregate !== 'count' && <Input label="Числовое поле" value={form.source.value_field} onChangeText={(value_field) => source({ value_field })} />}
      <Input label="Фильтр OData" placeholder="Posted eq true" value={form.source.filter} maxLength={500} onChangeText={(filter) => source({ filter })} />
    </Card> : <Card><Input label="Номер курса" value={form.course} keyboardType="number-pad" onChangeText={(course) => update({ course })} /></Card>}
    <Card>
      <Text variant="title">Куда записывать замеры</Text>
      {targets.isError && <Button title="Повторить загрузку" onPress={() => targets.refetch()} />}
      {current && <Button title={current.goal_title + ' · ' + current.metric_name} variant="accent" onPress={() => setChoosing(!choosing)} />}
      {(choosing || !current) && <>
        <Input label="Поиск по целям и KPI" value={search} onChangeText={setSearch} />
        {targets.data && !options.length && <Text tone="muted">{onec ? 'Нет активных показателей' : 'Создайте показатель в процентах'}</Text>}
        {options.filter((t) => (t.goal_title + ' ' + t.metric_name).toLowerCase().includes(search.trim().toLowerCase())).map((t) =>
          <Button key={t.metric_id} title={t.goal_title + ' · ' + t.metric_name + ' (' + UNITS[t.unit].short + ')'} variant="secondary"
            onPress={() => { update({ metric: t.metric_id }); setChoosing(false); }} />)}
      </>}
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <Text>По расписанию</Text>
        <Switch accessibilityLabel="По расписанию" value={form.enabled} onValueChange={(enabled) => update({ enabled })} />
      </View>
      {form.enabled && SYNC_INTERVALS.map((interval) => <Button key={interval} title={SYNC_INTERVAL_LABELS[interval]}
        variant={interval === form.interval ? 'accent' : 'secondary'} onPress={() => update({ interval })} />)}
    </Card>
    {!!status && <Text accessibilityLiveRegion="polite">{status}</Text>}
    <Button title={readonly ? 'Проверить формат' : 'Проверить без записи'} variant="secondary" loading={busy === 'test'} disabled={!!busy} onPress={() => test(false)} />
    {!readonly && <Button title="Сохранить" loading={busy === 'save'} disabled={!!busy || !current} onPress={() => test(true)} />}
  </Screen>;
}
