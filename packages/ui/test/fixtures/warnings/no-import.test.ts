// The setup file covers a test file that does not import `@usevibejs/ui/testing`.
import { onScopeDispose } from '@usevibejs/ui';
import { it } from 'vitest';

it('fails: a warning without mount', () => {
  onScopeDispose(() => {});
});
