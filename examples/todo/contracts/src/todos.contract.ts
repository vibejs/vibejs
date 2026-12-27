import { defineContract, del, get, patch, post } from '@usevibejs/contract';
import * as v from 'valibot';

export const Todo = v.object({ id: v.string(), title: v.string(), done: v.boolean() });

export const todos = defineContract('/todos', {
  list: get('/', { access: 'public', response: v.array(Todo) }),
  get: get('/:id', { access: 'public', response: Todo, errors: { TODO_NOT_FOUND: 404 } }),
  create: post('/', {
    access: 'public',
    invalidates: ['list'],
    body: v.object({ title: v.pipe(v.string(), v.trim(), v.minLength(1)) }),
    response: Todo,
  }),
  toggle: patch('/:id', {
    access: 'public',
    invalidates: ['list', 'get'],
    response: Todo,
    errors: { TODO_NOT_FOUND: 404 },
  }),
  remove: del('/:id', {
    access: 'public',
    invalidates: ['list', 'get'],
    errors: { TODO_NOT_FOUND: 404 },
  }),
});
