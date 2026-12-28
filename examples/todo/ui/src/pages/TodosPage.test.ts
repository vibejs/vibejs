import type { Plugin } from '@usevibejs/ui';
import { createMemoryHistory, createRouter } from '@usevibejs/ui/router';
import { flushPromises, mount } from '@usevibejs/ui/testing';
import { flagsPlugin } from 'todo-flags/ui';
import { expect, it, vi } from 'vitest';
import { API, createApi } from '../api.ts';
import { routes } from '../routes.ts';
import TodosPage from './TodosPage.vibe';

const problem = (status: number, code: string) =>
  Response.json(
    { type: 'about:blank', title: code, status, code },
    { status, headers: { 'content-type': 'application/problem+json' } },
  );

/** The page over an API whose fetch answers each request with `answer(method)`. */
async function render(answer: (method: string) => Response, plugins: Plugin[] = []) {
  const router = createRouter({ history: createMemoryHistory(), routes });
  const api = createApi(async (request) => answer(request.method));
  const wrapper = mount(TodosPage, { plugins: [router, ...plugins], provide: { [API]: api } });
  await router.isReady();
  await flushPromises();
  return wrapper;
}

it('lists the todos with a link to each and no Remove done button without the flag', async () => {
  const wrapper = await render(() => Response.json([{ id: 'a', title: 'Write', done: true }]));
  expect(wrapper.get('li a').text()).toBe('Write');
  expect(wrapper.get('li a').attributes('href')).toBe('/todos/a');
  expect(wrapper.get<HTMLInputElement>('li input').element.checked).toBe(true);
  expect(wrapper.find('.remove-done').exists()).toBe(false);
});

it('loads the list again after a create, because the contract says that it is stale', async () => {
  const todos: { id: string; title: string; done: boolean }[] = [];
  const methods: string[] = [];
  const wrapper = await render((method) => {
    methods.push(method);
    if (method === 'GET') return Response.json(todos);
    todos.push({ id: 'a', title: 'Write', done: false });
    return Response.json(todos[0]);
  });
  await wrapper.get('input').setValue('Write');
  await wrapper.get('form').trigger('submit');
  await vi.waitFor(() => expect(wrapper.get('li a').text()).toBe('Write'));
  expect(methods).toEqual(['GET', 'POST', 'GET']);
});

it('shows the error code of a failed create and keeps the title', async () => {
  const wrapper = await render((method) =>
    method === 'POST' ? problem(400, 'VALIDATION_FAILED') : Response.json([]),
  );
  await wrapper.get('input').setValue(' ');
  await wrapper.get('form').trigger('submit');
  await flushPromises();
  expect(wrapper.get('.error').text()).toBe('VALIDATION_FAILED');
  expect(wrapper.get<HTMLInputElement>('input').element.value).toBe(' ');
});

it('shows the error code of a failed toggle', async () => {
  const wrapper = await render((method) =>
    method === 'PATCH'
      ? problem(404, 'TODO_NOT_FOUND')
      : Response.json([{ id: 'a', title: 'Write', done: false }]),
  );
  const field = wrapper.get<HTMLInputElement>('li input');
  field.element.checked = true;
  await field.trigger('change');
  await flushPromises();
  expect(wrapper.get('.error').text()).toBe('TODO_NOT_FOUND');
  // The todo did not change, and the checkbox shows it.
  expect(field.element.checked).toBe(false);
});

it('shows the error code of a failed remove', async () => {
  const flags = flagsPlugin({ fetch: async () => Response.json({ removeDone: true }) });
  const wrapper = await render(
    (method) =>
      method === 'DELETE'
        ? problem(404, 'TODO_NOT_FOUND')
        : Response.json([{ id: 'a', title: 'Write', done: true }]),
    [flags],
  );
  await wrapper.get('.remove-done').trigger('click');
  await flushPromises();
  expect(wrapper.get('.error').text()).toBe('TODO_NOT_FOUND');
});

it('shows the error code instead of the list when loading it failed', async () => {
  const wrapper = await render(() => problem(500, 'INTERNAL'));
  expect(wrapper.get('.error').text()).toBe('INTERNAL');
  expect(wrapper.find('ul').exists()).toBe(false);
});
