import { defineContract, del, get, patch, post } from '@usevibejs/contract';
import * as v from 'valibot';

/** The id of one todo. The brand keeps the server from taking the id of another record. */
export const TodoId = v.pipe(v.string(), v.brand('TodoId'));
export type TodoId = v.InferOutput<typeof TodoId>;
const params = v.object({ id: TodoId });

export const Todo = v.object({ id: TodoId, title: v.string(), done: v.boolean() });

export const todos = defineContract('/todos', {
  list: get('/', { access: 'public', response: v.array(Todo) }),
  get: get('/:id', { access: 'public', params, response: Todo, errors: { TODO_NOT_FOUND: 404 } }),
  create: post('/', {
    access: 'public',
    invalidates: ['list'],
    body: v.object({ title: v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(200)) }),
    response: Todo,
  }),
  toggle: patch('/:id', {
    access: 'public',
    invalidates: ['list', 'get'],
    params,
    response: Todo,
    errors: { TODO_NOT_FOUND: 404 },
  }),
  remove: del('/:id', {
    access: 'public',
    invalidates: ['list', 'get'],
    params,
    errors: { TODO_NOT_FOUND: 404 },
  }),
});
