import { router, Stack, useLocalSearchParams } from 'expo-router';
import { Check, ChevronRight } from 'lucide-react-native';
import { useState } from 'react';
import { Alert, Modal, Pressable, View } from 'react-native';
import { BLOCKER_LABELS, checkUnitRange, formatDate, formatDuration, formatNumber, GOAL_STATUS_LABELS, KPI_STATE_LABELS, observationDay, OBSERVATION_SOURCE_LABELS, parseNumber, RISK_GRADE, RISK_TONE_LABELS, riskLevelOf, riskTone, UNITS, type BlockerReason, type Metric, type Risk } from '@offix/core';
import { dueText } from '../../lib/logic';
import { useInvalidateWork, useRoadmap } from '../../lib/queries';
import { api } from '../../lib/session';
import { font, usePalette } from '../../lib/theme';
import { KpiTrack, RiskItem, TaskRow } from '../../ui/domain';
import { Avatar, Button, Card, Empty, Input, Pill, Screen, SectionTitle, Text } from '../../ui/primitives';
import { DiscussionLink } from '../../ui/discussion';
import { GoalDocsLink, NotesLink } from '../../ui/notes';
import { Glass } from '../../ui/fx/Glass';
import { Hero } from '../../ui/fx/Hero';
import { heroVariantForTone } from '../../lib/fx';
import { CapillaryMap } from '../../ui/fx/CapillaryMap';
import { Odometer } from '../../ui/fx/Odometer';
import { useModuleOn } from '../../ui/modules';
import { AddMetric } from '../../ui/AddMetric';

export default function GoalScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const p = usePalette();
  const q = useRoadmap(id);
  const ai = useModuleOn('knowledge_ai');
  const invalidate = useInvalidateWork();
  const [observe, setObserve] = useState<Metric | null>(null);
  const [busy, setBusy] = useState(false);
  const r = q.data;
  if (!r)
    return (
      <Screen>
        {q.isError ? <Empty title="Цель не найдена" text="Возможно, её удалили или у вас нет к ней доступа." /> : <Text tone="faint">Загружаем…</Text>}
      </Screen>
    );
  const g = r.goal;
  const m = g.metrics.find((x) => x.is_primary) ?? g.metrics[0] ?? null;
  const today = r.timeline.today;
  const due = dueText(g.due_at, today);
  const tone = riskTone({ risk_level: g.status === 'active' ? riskLevelOf(r.risks) : undefined, kpi: m?.progress.state ?? null, status: g.status });
  const byId = new Map(r.tasks.map((t) => [t.id, t]));
  const visibleTasks = (ids: string[]) => ids.map((id) => byId.get(id)).filter((task) => !!task && task.status !== 'cancelled');
  const directTasks = visibleTasks(r.direct_task_ids);
  const groups = [
    ...r.subgoals.map((s) => ({ id: s.id, title: s.title, owner: s.owner?.display_name, tasks: visibleTasks(s.task_ids) })),
    ...(directTasks.length ? [{ id: 'direct', title: 'Задачи цели', owner: undefined, tasks: directTasks }] : []),
  ];
  const ready = g.checklist.every((c) => c.done);
  const noMapTasks = !r.tasks.some((task) => task.status !== 'cancelled');

  const activate = async () => {
    setBusy(true);
    try {
      await api(`/goals/${g.id}/activate`, { body: {} });
      await invalidate();
    } catch (e) {
      Alert.alert('Не удалось запустить', (e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const reschedule = (risk: Risk) => {
    const lines = (risk.proposals ?? []).map((x) => `• ${byId.get(x.task_id)?.title ?? 'Задача'}: ${formatDate(x.from_due, { short: true })} → ${formatDate(x.to_due, { short: true })} (+${x.shift_days} дн.)`).join('\n');
    Alert.alert('Перенести сроки?', `${lines}\n\nНичего не изменится, пока вы не подтвердите.`, [
      {
        text: 'Оставить',
        style: 'cancel',
        // Ответ «не переносить» тоже идёт в метрику «Доверие к переносам»; сроки не меняются.
        onPress: async () => {
          setBusy(true);
          try {
            await api(`/goals/${g.id}/reschedule/dismiss`, { body: { task_ids: (risk.proposals ?? []).map((x) => x.task_id) } });
            await invalidate();
          } catch (e) {
            Alert.alert('Не удалось сохранить решение', (e as Error).message);
          } finally {
            setBusy(false);
          }
        },
      },
      {
        text: 'Перенести',
        onPress: async () => {
          setBusy(true);
          try {
            await api(`/goals/${g.id}/reschedule`, { body: { changes: (risk.proposals ?? []).map((x) => ({ task_id: x.task_id, start_at: x.to_start, due_at: x.to_due })) } });
            await invalidate();
          } catch (e) {
            Alert.alert('Не удалось перенести', (e as Error).message);
          } finally {
            setBusy(false);
          }
        },
      },
    ]);
  };

  return (
    <Screen refreshing={q.isRefetching} onRefresh={() => q.refetch()}>
      <Stack.Screen options={{ title: g.parent_goal_id ? 'Подцель' : 'Цель' }} />
      <Hero mark={false} variant={heroVariantForTone(tone, m?.progress.state)}>
        <View style={{ padding: 16, gap: 16 }}>
          <View style={{ gap: 10 }}>
            <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap' }}>
              <Pill tone={g.status === 'active' ? 'accent' : g.status === 'completed' ? 'good' : g.status === 'on_hold' ? 'warn' : 'neutral'} dot>
                {GOAL_STATUS_LABELS[g.status]}
              </Pill>
              {g.units.map((u) => (
                <Pill key={u.id}>{u.name}</Pill>
              ))}
            </View>
            <Text variant="h2">{g.title}</Text>
            {g.owner ? (
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <Avatar name={g.owner.display_name} id={g.owner.id} size={22} />
                <Text variant="small" style={{ flex: 1 }}>
                  {g.owner.display_name}
                  <Text variant="small" tone={due.overdue ? 'bad' : 'faint'}>
                    {' · '}
                    {due.text}
                  </Text>
                </Text>
              </View>
            ) : (
              <Text variant="small" tone={due.overdue ? 'bad' : 'faint'}>{due.text}</Text>
            )}
          </View>

          <Glass tone="color" radius={22}>
            <View style={{ padding: 16, gap: 12 }}>
              {m ? (
                <>
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                    <Text variant="eyebrow" tone="faint" style={{ flexShrink: 1 }}>
                      {m.name}
                    </Text>
                    <Pill tone={tone === 'critical' ? 'bad' : tone === 'warning' ? 'warn' : tone === 'safe' ? 'good' : 'neutral'} dot>
                      {`${RISK_GRADE[tone]} · ${RISK_TONE_LABELS[tone]}`}
                    </Pill>
                  </View>
                  {m.current_value !== null && (
                    <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 6 }}>
                      <Odometer value={formatNumber(m.current_value, UNITS[m.unit].decimals)} style={{ fontSize: 40, fontFamily: font.bold, letterSpacing: -1.5, color: '#fff' }} />
                      <Text variant="small" style={{ marginBottom: 5 }}>
                        {UNITS[m.unit].short}
                      </Text>
                    </View>
                  )}
                  <KpiTrack baseline={m.baseline} target={m.target} current={m.current_value} unit={m.unit} progress={m.progress} size="lg" />
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                    <Text variant="caption" tone="faint" style={{ flex: 1 }}>
                      {m.last_observed_at ? (
                        <>
                          Замер {formatDate(observationDay(m.last_observed_at), { today })}
                          {m.last_observed_source && ` · ${OBSERVATION_SOURCE_LABELS[m.last_observed_source]}`}
                          {' · '}{KPI_STATE_LABELS[m.progress.state]}
                        </>
                      ) : 'Замеров ещё не было'}
                    </Text>
                    {g.permissions.record && g.status !== 'draft' && <Button title="Внести" variant="accent" onPress={() => setObserve(m)} style={{ minHeight: 38 }} />}
                  </View>
                </>
              ) : (
                <Empty title="KPI не задан" text="Добавьте показатель, чтобы отслеживать результат." />
              )}
            </View>
          </Glass>
        </View>
      </Hero>
      {g.permissions.edit && !m && <AddMetric goalId={g.id} />}
      {(g.permissions.edit || (g.permissions.record && g.status !== 'draft' && m)) && (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {g.permissions.edit && <>
            <Button title="+ Задача" variant="accent" style={{ flex: 1 }} onPress={() => router.push({ pathname: '/plan-task', params: { goalId: g.id } })} />
            <Button title="+ Подцель" variant="secondary" style={{ flex: 1 }} onPress={() => router.push({ pathname: '/goal/new', params: { parent: g.id } })} />
          </>}
          {g.permissions.record && g.status !== 'draft' && m && (
            <Button title="Импорт из таблицы" variant="secondary" style={{ width: '100%' }} onPress={() => router.push({ pathname: '/import-metric', params: { goalId: g.id } })} />
          )}
        </View>
      )}

      {!noMapTasks && (
        <>
          <SectionTitle title="Дорожная карта" />
          <CapillaryMap key={g.id} roadmap={r} />
        </>
      )}

      {g.status === 'draft' && (
        <Card>
          <Text variant="title">{ready ? 'Готова к запуску' : 'Чтобы запустить цель'}</Text>
          {g.checklist.map((c) => (
            <View key={c.key} style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              <View style={{ width: 20, height: 20, borderRadius: 10, alignItems: 'center', justifyContent: 'center', backgroundColor: c.done ? p.good : 'transparent', borderWidth: c.done ? 0 : 1.5, borderColor: p.line, borderStyle: 'dashed' }}>{c.done && <Check size={12} color="#fff" />}</View>
              <Text tone={c.done ? 'ink' : 'muted'}>{c.label}</Text>
            </View>
          ))}
          {g.permissions.activate && <Button title="Запустить цель" onPress={activate} disabled={!ready} loading={busy} />}
        </Card>
      )}

      {r.risks.length > 0 && g.status === 'active' && (
        <>
          <SectionTitle title="Риски" right={<Text tone="faint">{r.risks.length}</Text>} />
          <Card style={{ gap: 0, paddingVertical: 6 }}>
            {r.risks.map((risk) => (
              <View key={risk.id}>
                <RiskItem risk={risk} onPress={risk.task_ids[0] ? () => router.push(`/task/${risk.task_ids[0]}`) : undefined} />
                {!!risk.proposals?.length && g.permissions.manage && <Button title="Посмотреть перенос сроков" variant="secondary" disabled={busy} onPress={() => reschedule(risk)} style={{ marginLeft: 15, marginBottom: 10, minHeight: 40 }} />}
              </View>
            ))}
          </Card>
        </>
      )}

      <DiscussionLink type="goal" id={g.id} title={g.title} />
      <NotesLink goalId={g.id} goalTitle={g.title} />
      {ai && <GoalDocsLink goalId={g.id} goalTitle={g.title} canUpload={g.permissions.edit} />}

      {noMapTasks && <SectionTitle title="Дорожная карта" />}
      {groups.length ? (
        groups.map((grp, i) => (
          <Card key={grp.id} style={{ gap: 0, paddingVertical: 8 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 6 }}>
              <View style={{ width: 26, height: 26, borderRadius: 8, backgroundColor: p.surface2, alignItems: 'center', justifyContent: 'center' }}>
                <Text variant="caption">{grp.id === 'direct' ? '·' : i + 1}</Text>
              </View>
              <View style={{ flex: 1 }}>
                <Text style={{ fontFamily: font.semibold }}>{grp.title}</Text>
                {grp.owner && (
                  <Text variant="caption" tone="faint">
                    {grp.owner} · {grp.tasks.filter((t) => t!.status === 'done').length} из {grp.tasks.length}
                  </Text>
                )}
              </View>
              {grp.id !== 'direct' && (
                <Pressable accessibilityLabel="Открыть подцель" onPress={() => router.push(`/goal/${grp.id}`)} hitSlop={10}>
                  <ChevronRight size={18} color={p.ink3} />
                </Pressable>
              )}
            </View>
            {grp.tasks.map((t) => (
              <TaskRow key={t!.id} task={t!} today={today} critical={r.critical_path.includes(t!.id)} onPress={() => router.push(`/task/${t!.id}`)} />
            ))}
          </Card>
        ))
      ) : (
        <Card>
          <Empty title="Плана пока нет" text="Разбейте цель на подцели и задачи — offix покажет критический путь и риски." />
        </Card>
      )}

      {r.analytics.bottlenecks.length > 0 && (
        <>
          <SectionTitle title="Где теряется время" />
          <Card>
            {r.analytics.bottlenecks.map((b) => (
              <View key={b.key} style={{ gap: 6 }}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                  <Text variant="small">{b.key === 'review' ? 'Ожидание проверки' : (BLOCKER_LABELS[b.key as BlockerReason] ?? b.key)}</Text>
                  <Text variant="small" tone="faint">
                    {formatDuration(b.hours)} · {b.share}%
                  </Text>
                </View>
                <View style={{ height: 6, borderRadius: 6, backgroundColor: p.surface2, overflow: 'hidden' }}>
                  <View style={{ width: `${b.share}%`, height: '100%', backgroundColor: p.warn }} />
                </View>
              </View>
            ))}
          </Card>
        </>
      )}

      {observe && <ObserveSheet goalId={g.id} metric={observe} onClose={() => setObserve(null)} />}
    </Screen>
  );
}

function ObserveSheet({ goalId, metric, onClose }: { goalId: string; metric: Metric; onClose: () => void }) {
  const p = usePalette();
  const invalidate = useInvalidateWork();
  const [value, setValue] = useState('');
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    const v = parseNumber(value);
    if (v === null || Number.isNaN(v)) return setError('Введите число');
    const range = checkUnitRange(metric.unit, v);
    if (range) return setError(range);
    setBusy(true);
    try {
      await api(`/goals/${goalId}/metrics/${metric.id}/observations`, { body: { value: v, note: note.trim() || undefined } });
      await invalidate();
      onClose();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.35)' }} onPress={onClose} />
      <View style={{ backgroundColor: p.bg, padding: 20, paddingBottom: 40, gap: 14, borderTopLeftRadius: 24, borderTopRightRadius: 24 }}>
        <Text variant="title">Внести фактическое значение</Text>
        <Text variant="small" tone="muted">
          {metric.name}. Цель — {metric.target} {UNITS[metric.unit].short}.
        </Text>
        <Input label={`Значение, ${UNITS[metric.unit].short}`} value={value} onChangeText={(t) => (setValue(t), setError(null))} keyboardType="decimal-pad" autoFocus error={error} />
        <Input label="Откуда цифра" value={note} onChangeText={setNote} placeholder="Замер по 120 заявкам за неделю" />
        <Button title="Сохранить" onPress={save} loading={busy} />
      </View>
    </Modal>
  );
}
