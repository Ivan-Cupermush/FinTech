import { router } from 'expo-router';
import { Bell, CalendarDays, HandHelping, ListTodo, Search, SlidersHorizontal, X } from 'lucide-react-native';
import { useState } from 'react';
import { Pressable, ScrollView, TextInput, View } from 'react-native';
import {
  archiveNote,
  isOverdue,
  monthOf,
  noteDayLabel,
  plural,
  taskCalendar,
  taskMonthGrid,
  tasksForDay,
  todayIso,
  type Task,
} from '@offix/core';
import { TASK_SCOPES, TASK_SCOPE_EMPTY, taskSections, type TaskScope } from '../../lib/logic';
import { useDashboard, useMe, useTasks } from '../../lib/queries';
import { useModuleOn } from '../../ui/modules';
import { font, usePalette } from '../../lib/theme';
import { TaskRow } from '../../ui/domain';
import { taskResults, type Kind } from '../../lib/linen';
import { Hero } from '../../ui/fx/Hero';
import { MonthCalendar } from '../../ui/my-notes';
import { Avatar, Button, Card, Empty, Screen, Text } from '../../ui/primitives';

const shortcut = { paddingHorizontal: 14, minHeight: 44 } as const;

/** Задачи: мои, все, мои просьбы, наблюдаю и архив; список по срочности или календарь сроков. */
export default function Tasks() {
  const p = usePalette();
  const unread = useDashboard().data?.unread_notifications ?? 0;
  const notes = useModuleOn('my_notes');
  const me = useMe().data;
  const [scope, setScope] = useState<TaskScope>('mine');
  const [view, setView] = useState<'list' | 'calendar'>('list');
  const today = todayIso();
  const [month, setMonth] = useState(monthOf(today));
  const [day, setDay] = useState<string | null>(null);
  const q = useTasks(TASK_SCOPES.find((s) => s.value === scope)!.filter);
  const [term, setTerm] = useState('');
  const [kind, setKind] = useState<Kind>('all');
  const [byDate, setByDate] = useState(false);
  const { items: tasks, counts } = taskResults(q.data ?? [], term, kind, byDate);
  const archive = scope === 'archive';
  const calendar = view === 'calendar' && !archive;
  const sections = taskSections(tasks, today);
  const open = (t: Task) => router.push(`/task/${t.id}`);
  const row = (t: Task) => (
    <TaskRow
      linen
      key={t.id}
      task={t}
      today={today}
      showAssignee={scope !== 'mine'}
      meta={archive ? archiveNote({ archived_at: t.archived?.at ?? null, archived_by_name: t.archived?.by_name }, today) : undefined}
      onPress={() => open(t)}
    />
  );
  const empty =
    term.trim() || kind !== 'all'
      ? { title: 'Совпадений нет', text: 'Измените запрос или выберите другой фильтр.' }
      : TASK_SCOPE_EMPTY[scope];

  return (
    <Screen refreshing={q.isRefetching} onRefresh={() => q.refetch()}>
      <Hero variant="tasks" mark={false} style={{ marginHorizontal: -8, borderRadius: 24 }}>
        <View style={{ padding: 12, gap: 9 }}>
          <View style={{ flexDirection: 'row', gap: 6, alignItems: 'center' }}>
            <Text
              adjustsFontSizeToFit
              numberOfLines={1}
              style={{ flex: 1, fontSize: 25, lineHeight: 32, fontFamily: font.bold, letterSpacing: -0.85, color: '#fff' }}
            >
              ЗАДАЧИ
            </Text>
            {!archive && (
              <View style={{ flexDirection: 'row', padding: 3, borderRadius: 24, backgroundColor: '#00252077' }}>
                {(['list', 'calendar'] as const).map((mode) => {
                  const Icon = mode === 'list' ? ListTodo : CalendarDays;
                  const on = view === mode;
                  return (
                    <Pressable
                      key={mode}
                      accessibilityRole="tab"
                      accessibilityState={{ selected: on }}
                      accessibilityLabel={mode === 'list' ? 'Список' : 'Календарь'}
                      onPress={() => setView(mode)}
                      style={{
                        width: 35,
                        height: 33,
                        alignItems: 'center',
                        justifyContent: 'center',
                        borderRadius: 18,
                        backgroundColor: on ? '#fff' : 'transparent',
                      }}
                    >
                      <Icon color={on ? '#116548' : '#fff'} size={19} />
                    </Pressable>
                  );
                })}
              </View>
            )}
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={'Входящие, новых ' + unread}
              onPress={() => router.push('/inbox')}
              style={{
                width: 37,
                height: 37,
                alignItems: 'center',
                justifyContent: 'center',
                borderRadius: 19,
                backgroundColor: '#00252066',
              }}
            >
              <Bell size={20} color="#fff" />
              {unread > 0 && (
                <Text
                  style={{
                    position: 'absolute',
                    top: -5,
                    right: -4,
                    fontSize: 11,
                    lineHeight: 17,
                    backgroundColor: p.bad,
                    color: '#fff',
                    borderRadius: 9,
                    paddingHorizontal: 5,
                  }}
                >
                  {unread > 99 ? '99+' : unread}
                </Text>
              )}
            </Pressable>
            <Pressable accessibilityRole="button" accessibilityLabel="Профиль и настройки" onPress={() => router.push('/profile')}>
              <Avatar name={me?.display_name || 'Я'} id={me?.id} size={37} />
            </Pressable>
          </View>
          <View
            style={{
              flexDirection: 'row',
              gap: 9,
              alignItems: 'center',
              backgroundColor: p.surface,
              height: 44,
              borderRadius: 14,
              paddingHorizontal: 12,
            }}
          >
            <Search size={18} color={p.ink2} />
            <TextInput
              value={term}
              onChangeText={setTerm}
              accessibilityLabel="Поиск задач"
              placeholder="Поиск задач"
              placeholderTextColor={p.ink2}
              style={{ flex: 1, minWidth: 0, fontFamily: font.medium, fontSize: 16, color: p.ink, padding: 0 }}
            />
            {!!term && (
              <Pressable hitSlop={6} accessibilityLabel="Очистить поиск" onPress={() => setTerm('')}>
                <X size={17} color={p.ink2} />
              </Pressable>
            )}
            {!calendar && (
              <Pressable
                hitSlop={7}
                accessibilityRole="button"
                accessibilityState={{ selected: byDate }}
                accessibilityLabel={byDate ? 'Группировать по статусу' : 'Сначала ближайшие сроки'}
                onPress={() => setByDate(!byDate)}
              >
                <SlidersHorizontal size={19} color={byDate ? p.info : p.accent} />
              </Pressable>
            )}
          </View>
          {scope !== 'requests' && (
            <View style={{ flexDirection: 'row', backgroundColor: '#00252088', borderRadius: 15, padding: 3 }}>
              {(['all', 'task', 'request'] as const).map((k) => {
                const on = k === kind;
                return (
                  <Pressable
                    key={k}
                    accessibilityRole="tab"
                    accessibilityState={{ selected: on }}
                    onPress={() => setKind(k)}
                    style={{
                      flex: 1,
                      paddingHorizontal: 2,
                      minHeight: 35,
                      borderRadius: 12,
                      alignItems: 'center',
                      justifyContent: 'center',
                      backgroundColor: on ? '#fff' : 'transparent',
                    }}
                  >
                    <Text
                      numberOfLines={1}
                      adjustsFontSizeToFit
                      style={{ fontFamily: font.semibold, fontSize: 13, color: on ? '#124631' : '#fff' }}
                    >
                      {{ all: 'Всё', task: 'Задачи', request: 'Запросы' }[k]} {counts[k]}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          )}
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={{ gap: 5 }}
            accessibilityRole="tablist"
          >
            {TASK_SCOPES.map((s) => {
              const on = s.value === scope;
              return (
                <Pressable
                  key={s.value}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: on }}
                  onPress={() => {
                    setScope(s.value);
                    setKind('all');
                  }}
                  style={{
                    minHeight: 34,
                    borderRadius: 17,
                    paddingHorizontal: 11,
                    justifyContent: 'center',
                    backgroundColor: on ? '#DDF8EB' : '#FFFFFF25',
                  }}
                >
                  <Text style={{ fontFamily: font.semibold, color: on ? '#073E2D' : '#fff', fontSize: 13 }}>{s.label}</Text>
                </Pressable>
              );
            })}
          </ScrollView>
        </View>
      </Hero>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 7 }}>
        {me && me.role !== 'observer' && (
          <Button style={shortcut} title="+ Задача" variant="accent" onPress={() => router.push('/plan-task')} />
        )}
        <Button
          style={shortcut}
          title="Попросить"
          icon={<HandHelping size={16} color={p.accent} />}
          variant="secondary"
          onPress={() => router.push('/request')}
        />
        <Button style={shortcut} title="Пульс" variant="secondary" onPress={() => router.push('/pulse')} />
        {notes && <Button style={shortcut} title="Мои заметки" variant="secondary" onPress={() => router.push('/my-notes')} />}
      </ScrollView>
      {archive && (
        <Text variant="small" tone="faint">
          Закрытые задачи уходят в архив через 3 дня. Автор или руководитель может вернуть задачу.
        </Text>
      )}
      {calendar ? (
        <CalendarView tasks={tasks} today={today} month={month} day={day} onMonth={setMonth} onDay={setDay} row={row} />
      ) : (archive || byDate) && tasks.length ? (
        <View style={{ gap: 8 }}>
          <Text variant="eyebrow" tone="faint">
            {archive ? 'В архиве' : 'По сроку'} · {tasks.length}
          </Text>
          <View style={{ gap: 10 }}>{tasks.map(row)}</View>
        </View>
      ) : sections.length ? (
        sections.map((s) => (
          <View key={s.key} style={{ gap: 8 }}>
            <Text variant="eyebrow" tone={s.key === 'blocked' ? 'bad' : s.key === 'overdue' ? 'warn' : 'faint'}>
              {s.title} · {s.data.length}
            </Text>
            <View style={{ gap: 10 }}>{s.data.map(row)}</View>
          </View>
        ))
      ) : (
        !q.isLoading && (
          <Card>
            <Empty
              title={empty.title}
              text={empty.text}
              action={
                scope === 'requests' ? (
                  <Button title="Попросить коллегу" variant="secondary" onPress={() => router.push('/request')} />
                ) : undefined
              }
            />
          </Card>
        )
      )}
    </Screen>
  );
}

function CalendarView({
  tasks,
  today,
  month,
  day,
  onMonth,
  onDay,
  row,
}: {
  tasks: Task[];
  today: string;
  month: string;
  day: string | null;
  onMonth: (m: string) => void;
  onDay: (d: string | null) => void;
  row: (t: Task) => React.ReactNode;
}) {
  const p = usePalette();
  const days = taskCalendar(tasks, month, today);
  const total = days.reduce((s, d) => s + d.count, 0);
  const late = days.reduce((s, d) => s + d.late, 0);
  const items = tasksForDay(tasks, day, today);
  const overdue = day ? [] : tasks.filter((t) => t.status !== 'done' && t.status !== 'cancelled' && isOverdue(t, today));
  const groups = new Map<string, Task[]>();
  for (const t of items) groups.set(t.due_at!, [...(groups.get(t.due_at!) ?? []), t]);
  return (
    <>
      <MonthCalendar
        label="Календарь задач"
        variant="tasks"
        month={month}
        weeks={taskMonthGrid(month, days, { today, selected: day })}
        summary={
          total ? `${total} ${plural(total, ['срок', 'срока', 'сроков'])}${late ? ` · ${late} просрочено` : ''}` : 'сроков нет'
        }
        cellLabel={(c) => (c.count ? `, сроков: ${c.count}${c.late ? `, просрочено: ${c.late}` : ''}` : '')}
        onMonth={onMonth}
        onSelect={onDay}
      />
      <View style={{ flexDirection: 'row', gap: 8, marginTop: -6 }}>
        <Pressable
          accessibilityRole="button"
          onPress={() => {
            onMonth(monthOf(today));
            onDay(today);
          }}
          style={({ pressed }) => ({
            flexDirection: 'row',
            alignItems: 'center',
            gap: 6,
            height: 34,
            paddingHorizontal: 12,
            borderRadius: 17,
            backgroundColor: p.surface,
            borderWidth: 1,
            borderColor: p.line,
            opacity: pressed ? 0.7 : 1,
          })}
        >
          <CalendarDays size={15} color={p.ink2} />
          <Text variant="small">Сегодня</Text>
        </Pressable>
        {day && (
          <Pressable
            accessibilityRole="button"
            onPress={() => onDay(null)}
            style={({ pressed }) => ({
              justifyContent: 'center',
              height: 34,
              paddingHorizontal: 12,
              borderRadius: 17,
              backgroundColor: p.surface,
              borderWidth: 1,
              borderColor: p.line,
              opacity: pressed ? 0.7 : 1,
            })}
          >
            <Text variant="small">Ближайшая неделя</Text>
          </Pressable>
        )}
      </View>
      <Text variant="title">{day ? noteDayLabel(day, today) : 'Ближайшая неделя'}</Text>
      {overdue.length > 0 && (
        <View style={{ gap: 8 }}>
          <Text variant="eyebrow" tone="warn">
            Просрочены · {overdue.length}
          </Text>
          <View style={{ gap: 10 }}>{overdue.map(row)}</View>
        </View>
      )}
      {items.length
        ? [...groups.entries()].map(([d, list]) => (
            <View key={d} style={{ gap: 8 }}>
              {!day && (
                <Text variant="eyebrow" tone="faint">
                  {noteDayLabel(d, today)}
                </Text>
              )}
              <View style={{ gap: 10 }}>{list.map(row)}</View>
            </View>
          ))
        : !overdue.length && (
            <Card>
              <Empty title={day ? 'В этот день сроков нет' : 'На неделе сроков нет'} text="Выберите другой день в календаре." />
            </Card>
          )}
    </>
  );
}
