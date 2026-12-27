import { createClient, defineContract, del, get, post, type ApiResult } from '@usevibejs/contract';
import * as z from 'zod';

const Todo = z.object({ id: z.string(), title: z.string(), done: z.boolean() });
export type Todo = z.infer<typeof Todo>;

const todos = defineContract('/todos', {
  list: get('/', { access: 'public', response: z.array(Todo) }),
  one: get('/:id', { access: 'public', response: Todo, errors: { TODO_NOT_FOUND: 404 } }),
  create: post('/', { access: 'public', invalidates: ['list'], body: z.object({ title: z.string() }), response: Todo }),
  remove: del('/:id', { access: 'public', invalidates: ['list', 'one'], errors: { TODO_NOT_FOUND: 404 } }),
});

export const api = createClient({ todos }, { baseUrl: '/api' });
export type CreateResult = ApiResult<typeof todos.create>;
