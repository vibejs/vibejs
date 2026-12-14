import { createClient, type Client, type ClientOptions } from '@usevibejs/contract';
import type { InjectionKey } from '@usevibejs/ui';
import { health } from '../../contracts/src/health.contract.ts';

/** Every contract of the app. */
const contracts = { health };

export type Api = Client<typeof contracts>;

/** The API client, provided by the app and injected by components. */
export const API: InjectionKey<Api> = Symbol('api');

/**
 * The client of the app's contracts at `/api`; tests pass their own `fetch`. A server render
 * passes the page's own `/api` URL, since a server has no location to resolve `/api` against.
 */
export const createApi = (fetch?: ClientOptions['fetch'], baseUrl = '/api'): Api =>
  createClient(contracts, { baseUrl, fetch });
