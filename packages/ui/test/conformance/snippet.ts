// The format of a snippet: one source that both compilers read, and the events to run on it.

/** What a step can do to the rendered snippet. Selectors are relative to its container. */
export interface Page {
  get(selector: string): HTMLElement;
  click(selector: string, init?: MouseEventInit): void;
  /** Types `text` into a control as one edit: `input`, and `change` when it is left. */
  type(selector: string, text: string): void;
  key(selector: string, key: string, init?: KeyboardEventInit): void;
  /** Selects exactly the options with these texts. */
  pick(selector: string, ...options: string[]): void;
  fire(selector: string, event: string): void;
}

export type Step = (page: Page) => unknown;

export interface Snippet {
  /** The component files by name. `App` is the root. */
  files: Record<string, string>;
  steps: Step[];
}

const API =
  'computed effectScope inject nextTick onBeforeMount onBeforeUnmount onBeforeUpdate onErrorCaptured onMounted onUnmounted onUpdated provide reactive readonly ref shallowReactive shallowRef toRaw toRef toRefs toValue triggerRef unref useAttrs useId useSlots useTemplateRef watch watchEffect watchPostEffect'.split(
    ' ',
  );

/**
 * A component file from the body of its script and its template. The names of the framework, `log`
 * and the components that the file uses are imported, so that a snippet holds only what it tests.
 */
function file(source: string, components: string[]): string {
  const [script, template] = source.includes('---') ? source.split('---') : ['', source];
  const uses = (name: string) => {
    const kebab = name.replaceAll(/\B[A-Z]/g, '-$&').toLowerCase();
    return new RegExp(String.raw`(?<![\w$.])${name}\b|<${kebab}-?\b`).test(source);
  };
  const imports = [
    `import { ${API.filter(uses).join(', ')} } from 'framework';`,
    ...(uses('log') ? [`import { log } from './log';`] : []),
    ...components.filter(uses).map((name) => `import ${name} from './${name}.sfc';`),
  ];
  return `<script setup lang="ts">\n${imports.join('\n')}\n${script.trim()}\n</script>\n\n<template>\n${template.trim()}\n</template>\n`;
}

/** A snippet: `script --- template` of the root, the other components and the steps. */
export function snippet(
  app: string,
  components: Record<string, string> = {},
  steps: Step[] = [],
): Snippet {
  const names = Object.keys(components);
  const sources = Object.entries({ App: app, ...components });
  return {
    files: Object.fromEntries(sources.map(([name, source]) => [name, file(source, names)])),
    steps,
  };
}

/** The step most snippets need. */
export const click =
  (selector: string, init?: MouseEventInit): Step =>
  (page) =>
    page.click(selector, init);
