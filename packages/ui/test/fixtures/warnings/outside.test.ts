// A warning when no test runs fails the run.
import { onScopeDispose } from '@usevibejs/ui';
import { beforeAll, it } from 'vitest';

beforeAll(() => {
  onScopeDispose(() => {});
});

it('passes: but the run fails', () => {});
