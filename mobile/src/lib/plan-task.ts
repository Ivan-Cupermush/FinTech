import { isValidIsoDate, type Roadmap } from '@offix/core';

export interface TaskPlan {
  title: string;
  description: string;
  done: string;
  assignee: string | null;
  start: string;
  due: string;
  target: string;
  after: string[];
}

export function prepareTask(form: TaskPlan, roadmap?: Roadmap) {
  const title = form.title.trim();
  if (!title) throw new Error('Введите название задачи');
  if (form.start && !isValidIsoDate(form.start)) throw new Error('Проверьте дату начала');
  if (form.due && !isValidIsoDate(form.due)) throw new Error('Проверьте срок');
  if (form.start && form.due && form.due < form.start) throw new Error('Срок раньше даты начала');
  if (form.target && (!roadmap?.goal.permissions.edit || ![roadmap.goal, ...roadmap.subgoals].some((g) => g.id === form.target))) {
    throw new Error('Нет доступа к плану этой цели');
  }
  const open = new Set(roadmap?.tasks.filter((t) => t.status !== 'done' && t.status !== 'cancelled').map((t) => t.id));
  const dependencies = [...new Set(form.after)];
  if (dependencies.length > 50) throw new Error('Выберите до 50 предшественников');
  if (dependencies.some((id) => !form.target || !open.has(id))) throw new Error('План изменился. Проверьте связи');
  return {
    title, description: form.description.trim() || null, definition_of_done: form.done.trim() || null,
    assignee_id: form.assignee, start_at: form.start || null, due_at: form.due || null,
    goal_id: form.target || null, depends_on: dependencies,
  };
}
