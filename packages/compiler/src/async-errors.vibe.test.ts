// @vitest-environment jsdom
// Rejections of async handlers and hooks reach onErrorCaptured, on output of the built vibe().
import { nextTick } from '@usevibejs/ui';
import { mount } from '@usevibejs/ui/testing';
import { expect, it, test } from 'vitest';
import AsyncErrors from '../test/behavior/AsyncErrors.vibe';

/** Lets the promises settle. Vitest fails the run for a rejection that nothing handles. */
const settle = async () => {
  await nextTick();
  await new Promise((resolve) => setTimeout(resolve, 5));
};

const setup = async () => {
  const log: string[] = [];
  const w = mount(AsyncErrors, { props: { log: (text: string) => log.push(text) } });
  await settle();
  return { w, log };
};

test.each([
  ['path', 'path: native event handler'],
  ['call', 'call: native event handler'],
  ['semicolon', 'semicolon: native event handler'],
  ['lines', 'lines: native event handler'],
  ['local', 'a: native event handler'],
])('a rejected @click handler, written as %s', async (name, expected) => {
  const { w, log } = await setup();
  log.length = 0;
  await w.find(`.${name}`).trigger('click');
  await settle();
  expect(log).toEqual([expected]);
});

test('a rejected handler of a component event', async () => {
  const { w, log } = await setup();
  log.length = 0;
  await w.find('.component input').setValue('x');
  await settle();
  expect(log).toContain('component: component event handler');
});

it('reports the rejection of each async lifecycle hook', async () => {
  const { w, log } = await setup();
  await w.find('.count').trigger('click');
  await settle();
  w.unmount();
  await settle();
  expect(log).toEqual(
    ['beforeMount', 'mounted', 'updated', 'beforeUnmount', 'unmounted'].map(
      (name) => `${name}: ${name} hook`,
    ),
  );
});
