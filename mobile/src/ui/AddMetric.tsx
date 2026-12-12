import { useState } from 'react';
import { View } from 'react-native';
import { DIRECTION_LABELS, UNIT_IDS, UNITS, parseNumber, validateMetric, type UnitId } from '@offix/core';
import { ApiError } from '../lib/client';
import { useInvalidateWork } from '../lib/queries';
import { api } from '../lib/session';
import { Button, Card, Input, Text } from './primitives';
import { LiquidSegmented } from './fx/LiquidSegmented';

export function AddMetric({ goalId }: { goalId: string }) {
  const [expanded, setExpanded] = useState(false);
  const [name, setName] = useState('');
  const [unit, setUnit] = useState<UnitId>('minutes');
  const [direction, setDirection] = useState<'decrease' | 'increase'>('decrease');
  const [baseline, setBaseline] = useState('');
  const [target, setTarget] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const invalidate = useInvalidateWork();
  async function submit() {
    const body = { name: name.trim(), unit, direction, baseline: parseNumber(baseline) ?? NaN, target: parseNumber(target) ?? NaN };
    const errors = Object.values(validateMetric(body));
    if (errors.length) return setError(errors.join('. '));
    setBusy(true);
    setError('');
    try {
      await api('/goals/' + goalId + '/metrics', { body });
      await invalidate();
      setExpanded(false);
    } catch (e) {
      setError((e instanceof ApiError && Object.values(e.fields)[0]) || (e as Error).message);
    } finally { setBusy(false); }
  }
  if (!expanded) return <Button title="Добавить показатель" onPress={() => setExpanded(true)} />;
  return <Card>
    <Input label="Показатель" value={name} onChangeText={setName} />
    <LiquidSegmented value={direction} onChange={setDirection} options={(['decrease', 'increase'] as const).map((value) => ({ value, label: DIRECTION_LABELS[value] }))} />
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
      {UNIT_IDS.map((u) => <Button key={u} title={UNITS[u].label} variant={u === unit ? 'accent' : 'secondary'} onPress={() => setUnit(u)} />)}
    </View>
    <Input label="Сейчас" value={baseline} onChangeText={setBaseline} keyboardType="decimal-pad" />
    <Input label="Целевое значение" value={target} onChangeText={setTarget} keyboardType="decimal-pad" />
    {!!error && <Text tone="bad">{error}</Text>}
    <Button title="Сохранить показатель" loading={busy} onPress={submit} />
    <Button title="Отмена" variant="ghost" onPress={() => setExpanded(false)} />
  </Card>;
}
