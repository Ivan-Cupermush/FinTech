import {
  validateIntegrationConfig, type Integration, type IntegrationConfig, type IntegrationKind,
  type IntegrationTarget, type OneCConfig,
} from '@offix/core';

export function defaults(existing?: Integration) {
  const config = existing?.config;
  const source: OneCConfig = config && 'entity' in config ? config :
    { base_url: '', entity: '', date_field: 'Date', value_field: '', filter: '', aggregate: 'avg' };
  return {
    kind: existing?.kind ?? 'onec' as IntegrationKind, name: existing?.name ?? '',
    base: config?.base_url ?? '', course: config && 'course_id' in config ? String(config.course_id) : '',
    source, metric: existing?.metric.id ?? '', username: existing?.username ?? '',
    enabled: existing?.enabled ?? false, interval: existing?.interval_hours ?? 24,
  };
}

export type ConnectionForm = ReturnType<typeof defaults>;

export function connectionConfig(f: ConnectionForm): IntegrationConfig {
  const raw = f.kind === 'onec' ? { ...f.source, base_url: f.base } :
    { base_url: f.base, course_id: f.course, metric: 'completion_share' };
  const result = validateIntegrationConfig(f.kind, raw);
  if (!result.config) throw new Error(Object.values(result.errors).join('. '));
  if (f.kind === 'onec' && !f.username.trim()) throw new Error('Укажите пользователя 1С');
  return result.config;
}

export function connectionRequest(f: ConnectionForm, secret: string, targets: IntegrationTarget[], test: boolean, existing?: Integration) {
  const config = connectionConfig(f);
  if (existing && existing.kind !== f.kind) throw new Error('Создайте отдельное подключение для другого источника');
  if (!secret && (!existing?.secret_mask || config.base_url !== existing.config.base_url)) {
    throw new Error('Укажите пароль или токен для этого адреса');
  }
  const access = { config, username: f.kind === 'onec' ? f.username.trim() : null, ...(secret ? { secret } : {}) };
  if (test) return { ...access, kind: f.kind, id: existing?.id };
  if (!f.name.trim()) throw new Error('Назовите подключение');
  const target = targets.find((t) => t.metric_id === f.metric);
  if (!target || (f.kind === 'moodle' && target.unit !== 'percent')) throw new Error('Выберите подходящий показатель');
  return { ...access, ...(existing ? {} : { kind: f.kind }), name: f.name.trim(), metric_id: f.metric,
    enabled: f.enabled, interval_hours: f.interval };
}
