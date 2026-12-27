import { defineContract, del, get, post, raw } from '@usevibejs/contract';
import { z } from 'zod';

const User = z.object({ id: z.string(), email: z.email(), name: z.string() }).meta({ id: 'User' });

/** The fixture API with zod schemas; `User` is a named schema shared by three responses. */
export const contracts: object = {
  users: defineContract('/users', {
    list: get('/', {
      access: 'public',
      query: z.object({ q: z.string().optional(), limit: z.string().optional() }),
      response: z.array(User),
    }),
    findOne: get('/:id', {
      access: 'public',
      params: z.object({ id: z.uuid() }),
      headers: z.object({ 'x-tenant': z.string() }),
      response: User,
      errors: { USER_NOT_FOUND: 404 },
    }),
    create: post('/', {
      access: 'public',
      invalidates: [],
      body: z.object({ email: z.email(), name: z.string() }),
      response: User,
      status: 201,
      errors: { EMAIL_TAKEN: 409, INVALID_EMAIL: 400 },
      summary: 'Create a user',
      description: 'Creates a user and returns it.',
    }),
    remove: del('/:id', { access: 'public', invalidates: [], errors: { USER_NOT_FOUND: 404 } }),
    avatar: get('/:id/avatar', { access: 'public', response: raw('image/png') }),
  }),
  health: defineContract('/health', {
    check: get('/', { access: 'public', response: z.object({ ok: z.boolean() }) }),
  }),
};

export const libraryOptions: Record<string, unknown> | undefined = undefined;
