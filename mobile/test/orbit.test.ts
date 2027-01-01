import { describe, expect, it } from 'vitest';
import { planImport, toCsv, type Integration, type IntegrationTarget, type Report, type Roadmap } from '@offix/core';
import { compile } from 'css-select';
import { isWorkplaceUrl } from '../src/lib/client';
import { connectionRequest, defaults } from '../src/lib/connection';
import { MAX_TABLE_SIZE, readTable } from '../src/lib/metric-table';
import { tabSlots } from '../src/lib/modules';
import { swipeSteps, wrap } from '../src/lib/orbit';
import { prepareTask, type TaskPlan } from '../src/lib/plan-task';
import { printableReport } from '../src/lib/print-report';
import { retryKey } from '../src/lib/retry-key';

describe('кольцевая панель', () => {
  it.each([1, 3, 5, 7, 8, 9])('цикл длины %i, в обе стороны', (n) => {
    for (let i = -3 * n; i <= 3 * n; i++) {
      expect(wrap(i, n)).toBe(wrap(i + n, n));
      expect(wrap(wrap(i, n) - 1, n)).toBe(wrap(i - 1, n));
    }
  });
  it('обходит выключенные модули', () => {
    const { visible, at, count } = tabSlots([false, false, true, false, true], 0);
    expect(visible[wrap(at - 1, count)]).toBe(3);
    expect(wrap(0, 0)).toBe(-1);
  });
  it('свайп учитывает направление, скорость, случайный сдвиг и ширину', () => {
    expect(swipeSteps(2, 0, 72)).toBe(0);
    expect(swipeSteps(-22, -0.8, 72)).toBe(1);
    expect(swipeSteps(150, 0, 72)).toBe(-2);
    expect(swipeSteps(900, 2, 72)).toBe(-3);
    expect(swipeSteps(100, 1, 0)).toBe(0);
  });
});

const map = {
  goal: { id: 'a', permissions: { edit: true } }, subgoals: [{ id: 'b' }],
  tasks: [{ id: 'x', status: 'new' }, { id: 'y', status: 'done' }, { id: 'z', status: 'cancelled' }],
} as unknown as Roadmap;
const form: TaskPlan = { target: 'b', title: '  Проверить  ', start: '', due: '', done: 'Проверено', description: '', assignee: null, after: ['x', 'x'] };

describe('план цели', () => {
  it('вложенная цель, уникальные связи и условие готовности', () => {
    expect(prepareTask(form, map)).toMatchObject({ title: 'Проверить', goal_id: 'b', depends_on: ['x'], definition_of_done: 'Проверено' });
  });
  it.each(['y', 'z', 'other'])('исключает устаревшие связи %s', (id) => {
    expect(() => prepareTask({ ...form, after: [id] }, map)).toThrow();
  });
  it('без доступа или с чужой целью не отправляет', () => {
    expect(() => prepareTask(form)).toThrow();
    expect(() => prepareTask({ ...form, target: 'no' }, map)).toThrow();
    expect(() => prepareTask(form, { ...map, goal: { ...map.goal, permissions: { ...map.goal.permissions, edit: false } } })).toThrow();
  });
  it('проверяет даты и разрешает отдельную задачу', () => {
    expect(() => prepareTask({ ...form, due: '2026-02-29' }, map)).toThrow();
    expect(() => prepareTask({ ...form, start: '2026-12-10', due: '2026-12-09' }, map)).toThrow();
    expect(prepareTask({ ...form, target: '', after: [] }).goal_id).toBeNull();
  });
  it('сохраняет ключ повтора только при неизменной форме', () => {
    const key = retryKey();
    const first = key(form);
    expect(key({ ...form })).toBe(first);
    expect(key({ ...form, title: 'Другая' })).not.toBe(first);
  });
});

describe('импорт и экспорт', () => {
  it('распознаёт столбцы и оставляет только новые допустимые значения', () => {
    const table = readTable('\uFEFFДата;Доля\n01.01.2026;5%\n02.01.2026;60%\n02.01.2026;60%\n02.01.2026;20%\n03.01.2026;120%');
    const ctx = { existingDays: ['2026-01-01'], now: new Date('2026-06-01') };
    expect(table.dateCol).toBe(0);
    expect(table.valueCol).toBe(1);
    const planned = planImport(table, 0, 1, { ...ctx, unit: 'percent' });
    expect(planned.counts).toEqual({ ok: 2, duplicate: 2, error: 1 });
    expect(planned.observations.map((o) => o.value)).toEqual([60, 120]);
    expect(planned.rows[3]?.status).toBe('error');
    expect(planImport(table, 0, 1, { ...ctx, unit: 'minutes' }).observations).toHaveLength(0);
  });
  it('не даёт выровнять огромный разреженный файл и отклоняет повреждённые данные', () => {
    for (const s of [';'.repeat(999), 'a'.repeat(MAX_TABLE_SIZE + 1), '\0', 'x;y\n"a;1', 'a', '\n'.repeat(4500)]) {
      expect(() => readTable(s)).toThrow();
    }
  });
  it('печать экранирует пользовательский текст, CSV нейтрализует формулы', () => {
    const r = { company: '<img src="bad">', from: '2026-01-01', at: '2026-01-02', days: 7, goals: [], summary: ['<script>'], decisions: [], headline: { tasks_done: 0, blocker_median_hours: null, on_time: null } } as unknown as Report;
    const html = printableReport(r);
    expect(html).not.toContain('<img');
    expect(html).toContain('&lt;script&gt;');
    expect(toCsv([['=2+2']])).toContain("'=2+2");
  });
  it('совместимость обновлённого CSS-парсера со стеком SVG', () => {
    expect(compile('svg > path.icon, #tag[x^=a]')).toBeTypeOf('function');
  });
});

describe('защита настроек интеграций', () => {
  it('рабочий кабинет открывает только официальный HTTPS origin', () => {
    expect(isWorkplaceUrl('https://offixcrm.ru/account/')).toBe(true);
    for (const address of ['http://offixcrm.ru', 'https://offixcrm.ru:444/', 'https://user@offixcrm.ru/',
      'https://offixcrm.ru.example.org/', 'file:///test', 'blob:https://offixcrm.ru/test', 'data:text/plain,example', '']) {
      expect(isWorkplaceUrl(address)).toBe(false);
    }
  });
  const target = { metric_id: 'p', unit: 'percent' } as IntegrationTarget;
  const config = { base_url: 'https://courses.example.org', course_id: 3, metric: 'completion_share' };
  const existing = { kind: 'moodle', config, metric: { id: 'p' }, secret_mask: '••••', name: 'Курс' } as Integration;
  it('при обновлении не отправляет маску вместо пароля или смену типа', () => {
    const result = connectionRequest(defaults(existing), '', [target], false, existing);
    expect(result).not.toHaveProperty('secret');
    expect(result).not.toHaveProperty('kind');
    expect(result.config).toEqual(config);
  });
  it('смена адреса требует новый секрет даже при тестировании', () => {
    expect(() => connectionRequest({ ...defaults(existing), base: 'https://other.example.org' }, '', [], true, existing)).toThrow();
  });
  it('запрещает неподходящие единицы, логины в адресе и HTTP', () => {
    expect(() => connectionRequest(defaults(existing), 'example', [{ ...target, unit: 'minutes' }], false)).toThrow();
    for (const base of ['http://example.org', 'https://name@example.org', 'https://example.org/?secret=demo']) {
      expect(() => connectionRequest({ ...defaults(existing), base }, 'example', [target], false)).toThrow();
    }
  });
});
