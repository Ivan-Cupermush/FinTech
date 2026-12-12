import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { MinutesPanel } from '../src/features/meetings/MinutesPanel';
import { mockApi } from './render';

const meeting = {
  id: 'm', organizer_id: 'owner', title: 'План', participants: [], location: null, agenda: null,
  starts_at: '2026-10-19T13:00:00Z', ends_at: '2026-10-19T14:00:00Z',
};
const mount = () => render(<QueryClientProvider client={new QueryClient()}>
  <MinutesPanel meeting={meeting} onDirty={vi.fn()} />
</QueryClientProvider>);

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it('не включает микрофон и загрузку без подтверждения', async () => {
  mockApi({ 'GET /meetings/m/minutes': { enabled: true, minutes: null } });
  mount();
  const button = await screen.findByRole('button', { name: 'Записать с микрофона' });
  expect(button).toBeDisabled();
  expect(screen.getByLabelText('Загрузить аудио')).toBeDisabled();
  fireEvent.click(screen.getByRole('checkbox'));
  expect(button).toBeEnabled();
  expect(screen.getByLabelText('Загрузить аудио')).toBeEnabled();
});

it('в цель отправляет только выбранное поручение с правкой, без реплики и расшифровки', async () => {
  const calls = mockApi({
    'GET /meetings/m/minutes': { enabled: true, minutes: {
      id: 'record', state: 'ready', has_audio: false, expires_at: '2026-12-19T13:00:00Z', transcript: 'Закрытый текст',
      drafts: [{ id: 'a', title: 'Отчёт', evidence: '[05:12] Первая реплика' }, { id: 'b', title: 'План', evidence: '[65:20] Вторая реплика' }],
    } },
    'GET /goals': [{ id: 'g', title: 'Продажи' }], 'GET /users': [], 'POST /tasks': { id: 'task' },
  });
  mount();
  await screen.findByRole('option', { name: 'Продажи' });
  expect(screen.queryByRole('button', { name: /Открыть запись/ })).not.toBeInTheDocument();
  expect(calls.filter(c => c.method === 'POST')).toHaveLength(0);
  fireEvent.click(screen.getByRole('checkbox', { name: 'Поручение 2' }));
  fireEvent.change(screen.getByLabelText('Название поручения 2'), { target: { value: 'Сверить план' } });
  fireEvent.change(screen.getByLabelText('Цель'), { target: { value: 'g' } });
  fireEvent.click(screen.getByRole('button', { name: /Добавить в цель/ }));
  await waitFor(() => expect(calls.filter(c => c.method === 'POST')).toEqual([{
    path: '/tasks', method: 'POST', body: { title: 'Сверить план', goal_id: 'g', due_at: null, assignee_id: null,
      meeting_draft: { minutes_id: 'record', id: 'b' } },
  }]));
});

it('открывает запись рядом с поручением и перематывает к реплике без повторной загрузки', async () => {
  vi.stubGlobal('URL', class extends URL {
    static override createObjectURL = vi.fn(() => 'blob:record');
    static override revokeObjectURL = vi.fn();
  });
  const calls = mockApi({
    'GET /meetings/m/minutes': { enabled: true, minutes: {
      id: 'record', state: 'ready', has_audio: true, expires_at: '2026-12-19T13:00:00Z', transcript: 'Закрытый текст',
      drafts: [{ id: 'a', title: 'Отчёт', evidence: '[05:12] Первая реплика' }, { id: 'b', title: 'План', evidence: '[65:20] Вторая реплика' }],
    } },
    'GET /meetings/m/minutes/audio': () => new Response('test audio', { headers: { 'Content-Type': 'audio/webm' } }),
    'GET /goals': [], 'GET /users': [],
  });
  mount();
  fireEvent.click(await screen.findByRole('button', { name: 'Открыть запись с 05:12' }));
  const first = await screen.findByLabelText<HTMLAudioElement>('Запись с 05:12');
  fireEvent.loadedMetadata(first);
  expect(first.currentTime).toBe(312);
  fireEvent.click(screen.getByRole('button', { name: 'Открыть запись с 65:20' }));
  const second = await screen.findByLabelText<HTMLAudioElement>('Запись с 65:20');
  fireEvent.loadedMetadata(second);
  expect(second.currentTime).toBe(3920);
  expect(first).not.toBeInTheDocument();
  expect(calls.filter(c => c.path.endsWith('/audio'))).toHaveLength(1);
  expect(calls.filter(c => c.method === 'POST')).toHaveLength(0);
});
