import { defineContract, get } from '@usevibejs/contract';
import * as v from 'valibot';

export const health = defineContract('/health', {
  check: get('/', { access: 'public', response: v.object({ status: v.literal('ok') }) }),
});
