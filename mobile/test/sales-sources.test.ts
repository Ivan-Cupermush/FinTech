import type { KpiFilePreview } from '@offix/core';
import { describe, expect, it } from 'vitest';
import { linkSettings, sheetFields, type GoalTargets } from '../src/lib/sales-sources';

const person = { id: 'manager', name: 'Менеджер', position: null };
const sheet = { sheet: 'Январь', employee: 'Имя', suggested_user: person, month: '2026-01', has_results: true, warnings: [], metrics: [] };
const preview: KpiFilePreview = { people: [person], sheets: [sheet] };

describe('Файлы KPI сотрудников', () => {
  it('требует подтвердить допустимого получателя для одного листа', () => {
    expect(() => sheetFields(preview, 'another', '')).toThrow();
    expect(sheetFields(preview, person.id, '2026-06')).toEqual([['user_id', person.id], ['month', '2026-06']]);
  });
  it('не заменяет сотрудника или месяц сразу у всех листов без указания', () => {
    const many = { ...preview, sheets: [sheet, { ...sheet, month: '2026-02' }] };
    expect(sheetFields(many, person.id, '')).toEqual([]);
    expect(() => sheetFields({ ...many, sheets: [sheet, { ...sheet, suggested_user: null }] }, '', '')).toThrow();
  });
  it('проверяет даты до загрузки', () => {
    expect(() => sheetFields(preview, person.id, '2026-13')).toThrow();
    expect(() => sheetFields({ ...preview, sheets: [{ ...sheet, month: null }] }, person.id, '')).toThrow();
    expect(() => sheetFields({ ...preview, sheets: [] }, person.id, '')).toThrow();
  });
});

describe('Связь продаж с показателем цели', () => {
  const targets: GoalTargets = {
    metrics: [{ metric_id: 'p', metric_name: 'Доход', unit: 'rub', goal_id: 'g', goal_title: 'Рост' }],
    units: [{ id: 'u', name: 'Отдел' }], company: false,
  };
  it('соблюдает область доступа и единицы измерения', () => {
    expect(() => linkSettings(targets, 'p', 'quantity', 'u')).toThrow();
    expect(() => linkSettings(targets, 'p', 'revenue', '')).toThrow();
    expect(() => linkSettings(targets, 'p', 'revenue', 'other')).toThrow();
    expect(() => linkSettings(targets, 'foreign', 'revenue', 'u')).toThrow();
    expect(linkSettings(targets, 'p', 'revenue', 'u')).toEqual({ metric_id: 'p', measure: 'revenue', unit_id: 'u' });
    expect(linkSettings({ ...targets, company: true }, 'p', 'revenue', '').unit_id).toBeNull();
  });
});
