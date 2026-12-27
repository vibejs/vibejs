import { expect, it } from 'vitest';
import { trustHtml } from './trusted-html.ts';

it('returns the text as it is', () => {
  expect(trustHtml('<b>x</b>')).toBe('<b>x</b>');
});
