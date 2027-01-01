import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Directory, File, Paths } from 'expo-file-system';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import { useState } from 'react';
import { Platform, View } from 'react-native';
import {
  REPORT_SCHEDULES, REPORT_SCHEDULE_LABELS, REPORT_SCHEDULE_HINTS, reportCsv, reportFileName,
  reportSlotText, todayIso, type Report, type ReportSchedule, type ReportSubscription,
} from '@offix/core';
import { newIdempotencyKey } from '../lib/client';
import { printableReport } from '../lib/print-report';
import { api } from '../lib/session';
import { LiquidSegmented } from './fx/LiquidSegmented';
import { Button, Card, Text } from './primitives';

async function exportFile(report: Report, format: 'pdf' | 'csv') {
  if (!(await Sharing.isAvailableAsync())) throw new Error('На устройстве недоступен обмен файлами');
  const dir = new Directory(Paths.cache, 'offix-report-' + newIdempotencyKey());
  dir.create();
  const file = new File(dir, reportFileName(report, format));
  try {
    if (format === 'pdf') {
      const printed = await Print.printToFileAsync({ html: printableReport(report) });
      const tmp = new File(printed.uri);
      try { tmp.move(file); }
      catch (e) { if (tmp.exists) tmp.delete(); throw e; }
    } else {
      file.create();
      file.write(reportCsv(report));
    }
    await Sharing.shareAsync(file.uri, { dialogTitle: 'Поделиться отчётом', mimeType: format === 'pdf' ? 'application/pdf' : 'text/csv' });
  } finally {
    // Android получатель читает URI уже после закрытия системного меню.
    if (Platform.OS === 'ios') dir.delete();
    else setTimeout(() => { try { if (dir.exists) dir.delete(); } catch { /* Системный кэш. */ } }, 300_000);
  }
}

export function ReportFiles({ report }: { report: Report }) {
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  async function send(format: 'pdf' | 'csv') {
    setBusy(format);
    setError('');
    try { await exportFile(report, format); }
    catch (e) { setError((e as Error).message); }
    finally { setBusy(''); }
  }
  if (Platform.OS === 'web') return null;
  return <>
    <View style={{ flexDirection: 'row', gap: 10 }}>
      <Button title="Отчёт PDF" variant="secondary" style={{ flex: 1 }} loading={busy === 'pdf'} disabled={!!busy} onPress={() => send('pdf')} />
      <Button title="Таблица CSV" variant="secondary" style={{ flex: 1 }} loading={busy === 'csv'} disabled={!!busy} onPress={() => send('csv')} />
    </View>
    {!!error && <Text tone="bad">{error}</Text>}
  </>;
}

const subscriptionKey = ['report-subscription'];
const path = '/report/subscription';

export function Schedule() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: subscriptionKey, queryFn: () => api<ReportSubscription>(path) });
  const [next, setNext] = useState<ReportSchedule>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const sub = q.data;
  if (!sub) return q.isError ? <Button title="Повторить загрузку подписки" variant="secondary" onPress={() => q.refetch()} /> : null;
  const schedule = next ?? sub.schedule;
  async function change(enabled: boolean) {
    setBusy(true);
    setError('');
    try {
      const result = await api<ReportSubscription>(path, { method: 'PUT', body: { enabled, schedule } });
      qc.setQueryData(subscriptionKey, result);
      setNext(undefined);
    } catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  }
  return <Card>
    <Text variant="title">Отчёт на почту</Text>
    <Text tone="muted">{sub.email}</Text>
    <LiquidSegmented value={schedule} onChange={setNext} label="Частота писем"
      options={REPORT_SCHEDULES.map((value) => ({ value, label: REPORT_SCHEDULE_LABELS[value], disabled: busy }))} />
    <Text variant="small" tone="muted">{REPORT_SCHEDULE_HINTS[schedule]}</Text>
    {!sub.mail_available ? <Text tone="warn">На этом сервере отправка писем не настроена.</Text>
      : sub.enabled && sub.next_at && <Text>Следующий отчёт — {reportSlotText(sub.next_at, todayIso())}</Text>}
    {sub.mail_available && (!sub.enabled || schedule !== sub.schedule) && <Button title={sub.enabled ? 'Изменить расписание' : 'Подписаться'} loading={busy} onPress={() => change(true)} />}
    {sub.enabled && <Button title="Отменить подписку" variant="secondary" disabled={busy} onPress={() => change(false)} />}
    {!!error && <Text tone="bad">{error}</Text>}
  </Card>;
}
