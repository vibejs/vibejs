// @vitest-environment jsdom
// A slot under v-if, on output of the built vibe().
import { mount } from '@usevibejs/ui/testing';
import { expect, it } from 'vitest';
import ConditionalSlot from '../test/behavior/ConditionalSlot.vibe';

it('a v-if slot keeps its content while the result of its condition stays the same', async () => {
  const w = mount(ConditionalSlot, { props: { n: 1 } });
  const input = () => w.element.querySelector('input');
  const first = input()!;
  first.value = 'typed';
  await w.setProps({ n: 2 });
  expect(input()).toBe(first);
  expect(first.value).toBe('typed');
  expect(w.element.querySelector('header')!.textContent).toBe('n is 2 ');
  await w.setProps({ n: 0 });
  expect(input()).toBeNull();
  expect(w.element.querySelector('header')!.textContent).toBe('none');
  await w.setProps({ n: 3 });
  expect(input()).not.toBe(first);
});
