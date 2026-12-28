import type {
  AttributeNode,
  DirectiveNode,
  ElementNode,
  TemplateChildNode,
} from '@usevibejs/compiler';

// The numbers of `NodeTypes` and `ElementTypes`: the compiler is the project's, loaded by the check.
export const isElement = (node: TemplateChildNode): node is ElementNode => node.type === 1;
export const isComponent = (el: ElementNode): boolean => el.tagType === 1;

/** Whether `el` is an element of HTML or SVG, one of `tags` when there are any. */
export const isNative = (el: ElementNode, ...tags: string[]): boolean =>
  el.tagType === 0 && (tags.length === 0 || tags.includes(el.tag));

/** Each element under `nodes` with its ancestors, the outermost first. `v-pre` hides what is in it. */
export function* elements(
  nodes: TemplateChildNode[],
  ancestors: ElementNode[] = [],
): Generator<[el: ElementNode, ancestors: ElementNode[]]> {
  for (const node of nodes) {
    if (!isElement(node) || directive(node, 'pre')) continue;
    yield [node, ancestors];
    yield* elements(node.children, [...ancestors, node]);
  }
}

export const attribute = (el: ElementNode, name: string): AttributeNode | undefined =>
  el.props.find((p): p is AttributeNode => p.type === 6 && p.name === name);

export const directives = (el: ElementNode, name: string): DirectiveNode[] =>
  el.props.filter((p): p is DirectiveNode => p.type === 7 && p.name === name);

export const directive = (el: ElementNode, name: string): DirectiveNode | undefined =>
  directives(el, name)[0];

/** The value that the template writes in the attribute; empty when it has only the name. */
export const value = (el: ElementNode, name: string): string | undefined => {
  const found = attribute(el, name);
  return found && (found.value?.content ?? '');
};

export const bound = (el: ElementNode, name: string): DirectiveNode | undefined =>
  directives(el, 'bind').find((p) => p.arg?.content === name);

export const has = (el: ElementNode, name: string): boolean =>
  attribute(el, name) !== undefined || bound(el, name) !== undefined;

export const listener = (el: ElementNode, ...events: string[]): DirectiveNode | undefined =>
  directives(el, 'on').find((p) => events.includes(p.arg?.content ?? ''));

/** Whether an object may add any attribute, as `v-bind="attrs"` does. */
export const isOpen = (el: ElementNode): boolean =>
  directives(el, 'bind').some((p) => !p.arg?.isStatic);
