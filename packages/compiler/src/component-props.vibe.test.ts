// @vitest-environment jsdom
// Props, classes and listeners of a component that come from two sources, on output of the built vibe().
import { nextTick } from '@usevibejs/ui';
import { mount } from '@usevibejs/ui/testing';
import { describe, expect, it } from 'vitest';
import Merged from '../test/behavior/Merged.vibe';

/** Mounts Merged with a class and a click listener of its parent. */
const setupMerged = () => {
  const calls: string[] = [];
  const w = mount(Merged, { props: { class: 'attr', onClick: () => calls.push('attr') } });
  const field = (name: string) => w.element.querySelector(`.${name}`)!;
  const type = (name: string, value: string) => {
    const input = field(name).querySelector('input')!;
    input.value = value;
    input.dispatchEvent(new Event('input'));
  };
  return { w, calls, field, type };
};

describe('one name from two sources on a component', () => {
  it('merges class with :class and style with :style', () => {
    const { field } = setupMerged();
    expect(field('static').className).toBe('static bound');
    expect(field('static').getAttribute('style')).toBe('color: red; top: 1px;');
  });

  it('keeps v-model next to @update:modelValue', async () => {
    const { w, type } = setupMerged();
    type('model', 'b');
    type('named', 'c');
    await nextTick();
    expect(w.element.querySelector('output')!.textContent).toBe('b c');
    expect(w.emitted('log')).toEqual([['model b'], ['named c']]);
  });

  it('merges v-bind="$attrs" with the listener and the class of the component', () => {
    const { w, calls, field } = setupMerged();
    expect(field('spread').className).toBe('spread attr');
    field('spread').dispatchEvent(new MouseEvent('click'));
    expect(calls).toEqual(['attr']);
    expect(w.emitted('log')).toEqual([['own']]);
  });

  it('merges the class of v-bind="$attrs" with the class of an element', () => {
    expect(setupMerged().field('element').className).toBe('element attr');
  });
});
