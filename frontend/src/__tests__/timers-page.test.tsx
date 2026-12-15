import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { TimerDto } from '../api/timers';
import type { RecipeDto } from '../api/recipes';
import App from '../App';
import { TOKEN_STORAGE_KEY } from '../auth/AuthContext';

const RECIPE: RecipeDto = {
  id: 42,
  name: 'Гречка с грибами',
  ingredients: 'гречка, грибы',
  ingredient_list: [],
  instructions: 'Сварить.',
  difficulty_level: 'Легко',
  source_url: null,
  cooking_time_minutes: 30,
  servings: 2,
  steps: [
    { number: 1, text: 'Промыть крупу.', image_url: null },
    { number: 2, text: 'Варить.', image_url: null },
  ],
  nutrition: null,
};

function now(offsetSeconds = 0): string {
  return new Date(Date.now() + offsetSeconds * 1000).toISOString();
}

function timer(overrides: Partial<TimerDto> = {}): TimerDto {
  return {
    id: 1,
    recipe_id: 42,
    label: 'Гречка',
    duration_seconds: 600,
    started_at: now(-100),
    ends_at: now(125),
    remaining_seconds: 125,
    status: 'running',
    ...overrides,
  };
}

function jsonResponse(body: unknown, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    text: async () => JSON.stringify(body),
  } as Response;
}

function renderRecipe() {
  return render(
    <MemoryRouter initialEntries={['/recipes/42']}>
      <App />
    </MemoryRouter>,
  );
}

interface MockOptions {
  active?: TimerDto[];
  listStatus?: number;
  startStatus?: number;
  cancelStatus?: number;
}

function mockFetch({
  active = [],
  listStatus = 200,
  startStatus = 201,
  cancelStatus = 200,
}: MockOptions = {}) {
  let current = [...active];
  const calls: { url: string; method: string; body?: string }[] = [];
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method ?? 'GET';
    calls.push({ url, method, body: init?.body as string | undefined });

    if (url.includes('/timers/active')) {
      if (listStatus !== 200) {
        return jsonResponse({ error: 'Cannot load the timers' }, listStatus);
      }
      return jsonResponse({ server_time: now(), timers: current });
    }
    if (url.includes('/timers/')) {
      const id = Number(url.split('/').pop());
      if (cancelStatus !== 200) {
        return jsonResponse({ error: 'Cannot cancel the timer' }, cancelStatus);
      }
      current = current.filter((item) => item.id !== id);
      return jsonResponse({ message: `Timer ${id} cancelled` });
    }
    if (url.includes('/timers')) {
      if (startStatus !== 201) {
        return jsonResponse({ error: 'Cannot start the timer' }, startStatus);
      }
      const input = JSON.parse(String(init?.body)) as {
        recipe_id: number;
        duration_seconds: number;
        label: string;
      };
      const created = timer({
        id: 7,
        duration_seconds: input.duration_seconds,
        label: input.label,
        ends_at: now(input.duration_seconds),
        remaining_seconds: input.duration_seconds,
      });
      current = [...current, created];
      return jsonResponse({ server_time: now(), timer: created }, 201);
    }
    if (url.includes('/rating')) {
      return jsonResponse({ recipe_id: 42, value: null });
    }
    if (url.includes('/recipes/42')) {
      return jsonResponse(RECIPE);
    }
    if (url.includes('/favorite_recipes')) {
      return jsonResponse([]);
    }
    if (url.includes('/profile/fridge')) {
      return jsonResponse([]);
    }
    if (url.includes('/profile/preferences')) {
      return jsonResponse({ liked: 0, disliked: 0, allergies: [], preferences: [], ratings: [] });
    }
    return jsonResponse({ error: 'Not found' }, 404);
  });
  vi.stubGlobal('fetch', fetchMock);
  return { calls, fetchMock };
}

beforeEach(() => {
  window.localStorage.setItem(TOKEN_STORAGE_KEY, 'test-token');
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('timers on the recipe page', () => {
  it('shows a running timer with a countdown and stops it', async () => {
    const user = userEvent.setup();
    const { calls } = mockFetch({ active: [timer()] });
    renderRecipe();

    expect(await screen.findByText('Гречка')).toBeInTheDocument();
    const remaining = screen.getByLabelText('Осталось: Гречка');
    expect(remaining.textContent).toMatch(/^\d{2}:\d{2}$/);

    await user.click(screen.getByRole('button', { name: 'Остановить' }));

    expect(await screen.findByText('Активных таймеров нет.')).toBeInTheDocument();
    expect(calls.some((call) => call.method === 'DELETE' && call.url.endsWith('/timers/1'))).toBe(
      true,
    );
  });

  it('starts a timer for a step with the entered minutes', async () => {
    const user = userEvent.setup();
    const { calls } = mockFetch();
    renderRecipe();

    await screen.findByRole('heading', { level: 1, name: 'Гречка с грибами' });
    await user.click(screen.getByRole('button', { name: 'Таймер для шага 2' }));

    const dialog = screen.getByRole('dialog', { name: 'Таймер для шага 2' });
    const minutes = within(dialog).getByLabelText('Минуты');
    expect(minutes).toHaveValue(30);
    await user.clear(minutes);
    await user.type(minutes, '5');
    await user.click(within(dialog).getByRole('button', { name: 'Запустить' }));

    const post = calls.find((call) => call.method === 'POST' && call.url.endsWith('/timers'));
    expect(post).toBeDefined();
    expect(JSON.parse(String(post?.body))).toMatchObject({
      recipe_id: 42,
      duration_seconds: 300,
      label: 'Шаг 2',
    });
    // The step heading has the same text, so the timer is checked inside the panel.
    const panel = screen
      .getByRole('heading', { name: 'Таймеры' })
      .closest('section') as HTMLElement;
    expect(within(panel).getByText('Шаг 2')).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('does not start a timer with zero minutes', async () => {
    const user = userEvent.setup();
    mockFetch();
    renderRecipe();

    await user.click(await screen.findByRole('button', { name: 'Таймер для шага 1' }));
    const dialog = screen.getByRole('dialog', { name: 'Таймер для шага 1' });
    const minutes = within(dialog).getByLabelText('Минуты');
    await user.clear(minutes);
    await user.type(minutes, '0');

    expect(within(dialog).getByRole('button', { name: 'Запустить' })).toBeDisabled();
    expect(within(dialog).getByText(/Введите целое число минут/)).toBeInTheDocument();
  });

  it('reports a failed start inside the dialog', async () => {
    const user = userEvent.setup();
    mockFetch({ startStatus: 500 });
    renderRecipe();

    await user.click(await screen.findByRole('button', { name: 'Таймер для шага 1' }));
    await user.click(screen.getByRole('button', { name: 'Запустить' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(/Не удалось запустить таймер/);
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('marks an expired timer as finished', async () => {
    mockFetch({ active: [timer({ label: 'Духовка', ends_at: now(-30), remaining_seconds: 0 })] });
    renderRecipe();

    expect(await screen.findByText('Готово')).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Таймер «Духовка» завершён.');
  });

  it('uses the server remaining time when ends_at is broken', async () => {
    mockFetch({ active: [timer({ ends_at: 'not-a-date', remaining_seconds: 65 })] });
    renderRecipe();

    expect(await screen.findByText('01:05')).toBeInTheDocument();
  });

  it('closes the dialog with "Отмена" without a request', async () => {
    const user = userEvent.setup();
    const { calls } = mockFetch();
    renderRecipe();

    await user.click(await screen.findByRole('button', { name: 'Таймер для шага 1' }));
    await user.click(screen.getByRole('button', { name: 'Отмена' }));

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(calls.some((call) => call.method === 'POST')).toBe(false);
  });

  it('falls back to the step label when the label is cleared', async () => {
    const user = userEvent.setup();
    const { calls } = mockFetch();
    renderRecipe();

    await user.click(await screen.findByRole('button', { name: 'Таймер для шага 2' }));
    const dialog = screen.getByRole('dialog', { name: 'Таймер для шага 2' });
    await user.clear(within(dialog).getByLabelText('Подпись'));
    await user.click(within(dialog).getByRole('button', { name: 'Запустить' }));

    const post = calls.find((call) => call.method === 'POST' && call.url.endsWith('/timers'));
    expect(JSON.parse(String(post?.body))).toMatchObject({ label: 'Шаг 2' });
  });

  it('reports a failed cancel and keeps the timer', async () => {
    const user = userEvent.setup();
    mockFetch({ active: [timer()], cancelStatus: 500 });
    renderRecipe();

    await user.click(await screen.findByRole('button', { name: 'Остановить' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Не удалось остановить таймер.');
    expect(screen.getByText('Гречка')).toBeInTheDocument();
  });

  it('returns to the login screen when the token is rejected', async () => {
    mockFetch({ listStatus: 401 });
    renderRecipe();

    expect(await screen.findByRole('heading', { name: 'С возвращением!' })).toBeInTheDocument();
  });

  it('reports a failed list of timers', async () => {
    mockFetch({ listStatus: 500 });
    renderRecipe();

    expect(await screen.findByRole('alert')).toHaveTextContent('Не удалось загрузить таймеры.');
  });
});
