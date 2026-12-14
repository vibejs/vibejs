import { createClient, type Client, type ClientOptions } from '@usevibejs/contract';
import type { InjectionKey } from '@usevibejs/ui';
import type * as v from 'valibot';
import { health } from '../../contracts/src/health.contract.ts';
import { todos, type Todo } from '../../contracts/src/todos.contract.ts';

/** Every contract of the app. */
const contracts = { todos, health };

export type Api = Client<typeof contracts>;

/** The API client, provided by the app and injected by components. */
export const API: InjectionKey<Api> = Symbol('api');

/** The todos of a successful `GET /api/todos`. */
export type Todos = v.InferOutput<typeof Todo>[];

/**
 * The todo list the server rendered: provided by the server entry and, read back from the
 * document, by the browser, so the hydrated page starts with the same list.
 */
export const TODOS: InjectionKey<Todos | undefined> = Symbol('todos');

/**
 * The client of the app's contracts at `/api`; tests pass `app.fetch`. The server entry passes
 * the page's own `/api` URL, since a server has no location to resolve `/api` against.
 */
export const createApi = (fetch?: ClientOptions['fetch'], baseUrl = '/api'): Api =>
  createClient(contracts, { baseUrl, fetch });
