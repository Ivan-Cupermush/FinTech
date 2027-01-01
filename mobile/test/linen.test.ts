import { describe, expect, it } from 'vitest';
import { deadlineParts } from '../src/lib/deadline';
import { fixedTabs } from '../src/lib/linen';

describe('Срок на карточке', () => {
  it('не добавляет полночь к дате без времени', () => {
    expect(deadlineParts('2027-01-01')).toEqual({ day: 1, month: 'янв', time: null, full: '1 янв 2027' });
  });
  it('показывает локальное время, включая нули', () => {
    const date = new Date(2026, 11, 28, 9, 5);
    expect(deadlineParts(date.toISOString())?.full).toBe('28 дек 2026 09:05');
  });
  it('не подменяет ошибочную дату соседним месяцем', () => {
    for (const input of ['2026-02-29', '2026-13-01', null, '', 'bad']) expect(deadlineParts(input)).toBeNull();
    expect(deadlineParts('2028-02-29')?.day).toBe(29);
  });
});

describe('Панель сотрудника', () => {
  it('не размножает разделы и оставляет место открытому разделу', () => {
    expect(fixedTabs(3, -1)).toEqual([0, 1, 2]);
    expect(fixedTabs(9, 0)).toEqual([0, 1, 2, 3, 4]);
    expect(fixedTabs(9, 8)).toEqual([0, 1, 2, 3, 8]);
  });
});
