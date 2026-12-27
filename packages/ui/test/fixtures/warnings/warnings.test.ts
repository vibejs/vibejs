// User tests that cause warnings. The title says how each test must end.
import { onBeforeUnmount, onScopeDispose, useTemplateRef, type Component } from '@usevibejs/ui';
import { expectWarning, mount } from '@usevibejs/ui/testing';
import { afterEach, describe, expect, it } from 'vitest';

/** Warns VIBE5208. */
const registerTwice = () => {
  useTemplateRef('input');
  useTemplateRef('input');
};
const Reader: Component = {
  name: 'Reader',
  setup: registerTwice,
  render: () => [],
};
const Leaver: Component = {
  name: 'Leaver',
  setup: () => onBeforeUnmount(registerTwice),
  render: () => [],
};
const Broken: Component = {
  name: 'Broken',
  setup() {
    throw new Error('no data');
  },
  render: () => [],
};

it('fails: a warning in mount', () => {
  mount(Reader);
});

it('fails: a warning while the test unmounts', () => {
  mount(Leaver);
});

it('fails: an error that only the console showed', () => {
  mount(Broken);
});

it('fails: a warning that a handler of the app takes', () => {
  mount(Reader, { plugins: [(app) => void (app.config.warnHandler = () => {})] });
});

it('fails: an expected warning that does not appear', () => {
  expectWarning('VIBE5208');
  mount(Broken, { plugins: [(app) => void (app.config.errorHandler = () => {})] });
});

it('fails: another warning than the expected one', () => {
  expectWarning('VIBE5208');
  mount(Reader);
  onScopeDispose(() => {});
});

it('passes: an expected warning', () => {
  mount(Reader);
  mount(Reader);
  expectWarning('VIBE5208');
});

it('passes: no warning', () => {
  expect(mount({ render: () => document.createTextNode('ok') } as Component).text()).toBe('ok');
});

let runs = 0;
it('passes: a retry starts without the warnings of the first run', { retry: 1 }, () => {
  if (runs++ === 0) mount(Reader);
});

describe('hooks', () => {
  afterEach(() => {
    mount(Reader);
  });
  it('fails: a warning in afterEach', () => {});
});
