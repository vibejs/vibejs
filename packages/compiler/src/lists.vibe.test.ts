// @vitest-environment jsdom
// Rows of plain objects and the defaults in slot and v-for patterns, on output of the built vibe().
import { mount } from '@usevibejs/ui/testing';
import { expect, it } from 'vitest';
import Defaults from '../test/behavior/Defaults.vibe';
import Triggered from '../test/behavior/Triggered.vibe';

it('shows a changed item of a shallowRef list after triggerRef', async () => {
  const w = mount(Triggered);
  const texts = () => [...w.element.querySelectorAll('p, b')].map((el) => el.textContent.trim());
  expect(texts()).toEqual(['ax', 'b', 'a', 'b']);
  await w.find('button').trigger('click');
  // The rows, the rows of a nested list, and the rows of a computed list.
  expect(texts()).toEqual(['changedy', 'b', 'changed', 'b']);
  expect(w.find('p').attributes('title')).toBe('changed');
});

it('reads the bindings of the script and outer locals in the defaults of a pattern', async () => {
  const w = mount(Defaults);
  const texts = (selector: string) =>
    [...w.element.querySelectorAll(selector)].map((el) => el.textContent.trim());
  expect(texts('ul li')).toEqual(['1oneM2', '2noneM2', 'one', 'xnone']);
  expect(texts('ol li')).toEqual(['one', 'none']);
  await w.find('button').trigger('click');
  expect(texts('ul li')).toEqual(['1oneM2', '2emptyM2', 'one', 'xempty']);
  expect(texts('ol li')).toEqual(['one', 'empty']);
});
