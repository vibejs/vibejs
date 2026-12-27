import { defineContract, get } from '@usevibejs/contract';
import * as v from 'valibot';

export const flags = defineContract('/flags', {
  list: get('/', { access: 'public', response: v.record(v.string(), v.boolean()) }),
});
