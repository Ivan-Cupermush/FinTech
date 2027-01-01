import type { KpiFilePreview, SalesGoalLink } from '@offix/core';

export interface GoalTargets {
  metrics: { metric_id: string; metric_name: string; unit: string; goal_id: string; goal_title: string }[];
  units: { id: string; name: string }[];
  company?: boolean;
}

export function linkSettings(targets: GoalTargets, metricId: string, measure: SalesGoalLink['measure'], unitId: string) {
  const m = targets.metrics.find((t) => t.metric_id === metricId);
  if (!m || m.unit !== (measure === 'revenue' ? 'rub' : 'count')) throw new Error('Проверьте единицы измерения KPI');
  if (unitId ? !targets.units.some((u) => u.id === unitId) : !targets.company) throw new Error('Выберите доступное подразделение');
  return { metric_id: metricId, measure, unit_id: unitId || null };
}

export function sheetFields(preview: KpiFilePreview, who: string, month: string) {
  const fields: [string, string][] = [];
  if (!preview.sheets.length) throw new Error('Нет листов для загрузки');
  if (preview.sheets.length === 1) {
    if (!who || !preview.people.some((p) => p.id === who)) throw new Error('Выберите сотрудника');
    fields.push(['user_id', who]);
  } else if (preview.sheets.some((s) => !s.suggested_user || !preview.people.some((p) => p.id === s.suggested_user?.id))) {
    throw new Error('Сначала сопоставьте имена сотрудников для всех листов');
  }
  if (month) {
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw new Error('Укажите месяц в формате ГГГГ-ММ');
    fields.push(['month', month]);
  } else if (preview.sheets.some((s) => !s.month)) throw new Error('Не хватает месяца для части листов');
  return fields;
}
