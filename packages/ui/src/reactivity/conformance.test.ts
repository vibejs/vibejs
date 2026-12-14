// @vitest-environment node
// Upstream: stackblitz/alien-signals@8734d386d925025d0e99419bd9161c17b112c5ee tests/conformance.spec.ts (MIT)
import {
  behaviors,
  correctness,
  runCase,
  runProbe,
  type ReactiveFramework,
} from 'reactive-framework-test-suite';
import { describe, expect, test } from 'vitest';
import { onWatcherCleanup, watchSyncEffect } from '../runtime/watch.ts';
import { computed } from './computed.ts';
import { endBatch, setActiveSub, startBatch } from './core.ts';
import { effectScope } from './effectScope.ts';
import { shallowRef } from './ref.ts';

function untracked<T>(fn: () => T): T {
  const prev = setActiveSub(undefined);
  try {
    return fn();
  } finally {
    setActiveSub(prev);
  }
}

const framework: ReactiveFramework = {
  name: 'vibe.js',
  signal(initialValue) {
    const signal = shallowRef(initialValue);
    return {
      read: () => signal.value,
      write: (value) => {
        signal.value = value;
      },
    };
  },
  computed(fn) {
    const c = computed(fn);
    return { read: () => c.value };
  },
  // The cleanup that `fn` may return is a watcher cleanup: it runs, untracked, before the next run
  // and when the watcher or its scope stops.
  effect: (fn) =>
    watchSyncEffect(() => {
      const cleanup = fn();
      if (cleanup) onWatcherCleanup(cleanup);
    }),
  run(fn) {
    const scope = effectScope();
    scope.run(fn);
    scope.stop();
  },
  batch(fn) {
    startBatch();
    try {
      fn();
    } finally {
      endBatch();
    }
  },
  untracked,
  effectCleanup: true,
};

for (const section of correctness) {
  // oxlint-disable-next-line vitest/valid-title -- the suite names its sections
  describe(section.name, () => {
    for (const c of section.cases) {
      // oxlint-disable-next-line vitest/valid-title -- the suite names its cases
      test(`#${c.id} ${c.title}`, () => {
        expect(runCase(framework, c)).toEqual({ status: 'pass' });
      });
    }
  });
}

// Where valid designs differ, the snapshot records this layer's choice. #209 and #210 follow its
// ownership model: an effect belongs to the scope active when it is created, not to an enclosing effect.
test('implements the behavior variants recorded here', () => {
  const variants = Object.fromEntries(
    behaviors.cases.map((p) => [`#${p.id} ${p.title}`, runProbe(framework, p)]),
  );
  expect(variants).toMatchSnapshot();
});
