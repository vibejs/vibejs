import { createMemoryHistory, createRouter } from '@usevibejs/ui/router';
import { flushPromises, mount } from '@usevibejs/ui/testing';
import { expect, it } from 'vitest';
import { API, createApi, TODOS } from '../api.ts';
import { routes } from '../routes.ts';
import TodosPage from './TodosPage.vibe';

const problem = (status: number, code: string) =>
  Response.json(
    { type: 'about:blank', title: code, status, code },
    { status, headers: { 'content-type': 'application/problem+json' } },
  );

/** The page over an API whose fetch answers each request with `answer(method)`. */
async function render(answer: (method: string) => Response) {
  const router = createRouter({ history: createMemoryHistory(), routes });
  const api = createApi(async (request) => answer(request.method));
  const wrapper = mount(TodosPage, { plugins: [router], provide: { [API]: api } });
  await router.isReady();
  await flushPromises();
  return wrapper;
}

it('lists the todos with a link to each', async () => {
  const wrapper = await render(() => Response.json([{ id: 'a', title: 'Write', done: true }]));
  expect(wrapper.get('li a').text()).toBe('Write');
  expect(wrapper.get('li a').attributes('href')).toBe('/todos/a');
  expect(wrapper.get<HTMLInputElement>('li input').element.checked).toBe(true);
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

it('shows the error code instead of the list when loading it failed', async () => {
  const wrapper = await render(() => problem(500, 'INTERNAL'));
  expect(wrapper.get('.error').text()).toBe('INTERNAL');
  expect(wrapper.find('ul').exists()).toBe(false);
});

it('shows the list the server rendered until the browser has loaded it', async () => {
  const { promise: loaded, resolve: answer } = Promise.withResolvers<void>();
  const rendered = [{ id: 'a', title: 'Rendered', done: false }];
  const router = createRouter({ history: createMemoryHistory(), routes });
  const api = createApi(async () => {
    await loaded;
    return Response.json([{ id: 'b', title: 'Loaded', done: false }]);
  });
  const wrapper = mount(TodosPage, {
    plugins: [router],
    provide: { [API]: api, [TODOS]: rendered },
  });
  await router.isReady();
  expect(wrapper.get('li a').text()).toBe('Rendered');
  answer();
  await flushPromises();
  expect(wrapper.get('li a').text()).toBe('Loaded');
});
